import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Config } from "../src/config.ts";
import type { Fields } from "../src/model.ts";
import { MemoryProvider } from "../src/provider.ts";
import { diffSnapshot, MAX_SNAPSHOTS, SnapshotError, SnapshotStore } from "../src/snapshot.ts";
import { JsonStore } from "../src/store.ts";
import { createDashboard } from "../src/web/server.ts";

const side = (o: Record<string, Fields>) => new Map(Object.entries(o));
const at = (i: number) => new Date(2026, 11, 11, 9, 0, i);

async function tmp() {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-snap-"));
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

test("snapshot saves content once per distinct TC and reads it back", async () => {
  const t = await tmp();
  try {
    const s = new SnapshotStore(t.dir);
    const a = side({ T1: { ID: "T1", 동작: "a" }, T2: { ID: "T2", 동작: "b", 결과: "" } });
    await s.save(a, "첫 저장", at(1));
    await s.save(side({ ...Object.fromEntries(a), T2: { ID: "T2", 동작: "b2" } }), "", at(2));
    assert.equal((await readdir(join(t.dir, "snapshots", "objects"))).length, 3); // T1 shared, T2 twice
    const list = await s.list();
    assert.deepEqual(list.map((x) => [x.label, x.count, x.pinned]), [["첫 저장", 2, false], ["", 2, false]]);
    assert.deepEqual(await s.read(list[0]!.id), side({ T1: { ID: "T1", 동작: "a" }, T2: { ID: "T2", 동작: "b" } }));
  } finally {
    await t.cleanup();
  }
});

test("dirty ignores key order and empty cells; reports added, removed and changed", async () => {
  const t = await tmp();
  try {
    const s = new SnapshotStore(t.dir);
    assert.equal(await s.dirty(side({})), undefined); // never saved
    await s.save(side({ T1: { ID: "T1", 동작: "a" }, T2: { ID: "T2", 동작: "b" } }), "", at(1));
    const same = await s.dirty(side({ T2: { 동작: "b", ID: "T2", 비고: "" }, T1: { ID: "T1", 동작: "a" } }));
    assert.deepEqual(same!.diff, { added: [], removed: [], changed: [] });
    const d = await s.dirty(side({ T1: { ID: "T1", 동작: "a!" }, T3: { ID: "T3" } }));
    assert.deepEqual(d!.diff, { added: ["T3"], removed: ["T2"], changed: ["T1"] });
  } finally {
    await t.cleanup();
  }
});

test("past the limit the oldest unpinned snapshot goes; all pinned refuses", async () => {
  const t = await tmp();
  try {
    const s = new SnapshotStore(t.dir);
    for (let i = 0; i < MAX_SNAPSHOTS; i++) await s.save(side({ [`T${i}`]: { ID: `T${i}` } }), `s${i}`, at(i));
    const first = (await s.list())[0]!;
    await s.setPinned(first.id, true);
    const r = await s.save(side({ X: { ID: "X" } }), "new", at(30));
    assert.deepEqual(r.dropped.map((x) => x.label), ["s1"]);
    const labels = (await s.list()).map((x) => x.label);
    assert.equal(labels.length, MAX_SNAPSHOTS);
    assert.equal(labels[0], "s0"); // pinned stays
    assert.equal(labels.at(-1), "new");
    // the dropped snapshot's content file is gone, the others stay
    const objects = await readdir(join(t.dir, "snapshots", "objects"));
    assert.equal(objects.length, MAX_SNAPSHOTS);

    for (const x of await s.list()) await s.setPinned(x.id, true);
    await assert.rejects(s.save(side({}), "", at(40)), SnapshotError);
    assert.equal((await s.list()).length, MAX_SNAPSHOTS);
  } finally {
    await t.cleanup();
  }
});

test("removing a snapshot collects content no other snapshot uses", async () => {
  const t = await tmp();
  try {
    const s = new SnapshotStore(t.dir);
    await s.save(side({ T1: { ID: "T1", 동작: "a" } }), "", at(1));
    await s.save(side({ T1: { ID: "T1", 동작: "b" } }), "", at(2));
    const [old] = await s.list();
    await s.remove(old!.id);
    assert.equal((await readdir(join(t.dir, "snapshots", "objects"))).length, 1);
    await assert.rejects(s.remove(old!.id), SnapshotError);
    await assert.rejects(s.read("../../etc"), SnapshotError);
    assert.deepEqual(diffSnapshot({}, side({})), { added: [], removed: [], changed: [] });
  } finally {
    await t.cleanup();
  }
});

function call(port: number, method: string, path: string, token: string, body?: unknown) {
  return new Promise<{ status: number; data: any }>((resolve, reject) => {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const req = request(
      {
        host: "127.0.0.1", port, method, path,
        headers: { host: `127.0.0.1:${port}`, "x-tc2j-token": token, ...(text ? { "content-type": "application/json", "content-length": Buffer.byteLength(text) } : {}) },
      },
      (res) => {
        let s = "";
        res.setEncoding("utf8");
        res.on("data", (c: string) => (s += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, data: s ? JSON.parse(s) : undefined }));
      },
    );
    req.on("error", reject);
    req.end(text);
  });
}

test("dashboard snapshots: dirty flag on the TC list, save, diff, restore preview and apply", async () => {
  const t = await tmp();
  const cfg: Config = {
    provider: { type: "file", path: "unused" },
    sources: [{ key: "", sheet: "TC", dataDir: t.dir }],
    headerRow: 1, idColumn: "ID", axes: [], columns: ["ID", "동작"], dataDir: t.dir,
  };
  const store = new JsonStore(t.dir);
  await store.write("T1", { ID: "T1", 동작: "a" });
  await store.write("T2", { ID: "T2", 동작: "b" });
  const dash = createDashboard(cfg, async () => new MemoryProvider({ TC: [["ID", "동작"]] }));
  const port = await dash.listen(0);
  const tok = dash.token;
  try {
    let list = await call(port, "GET", "/api/sources/0/tcs", tok);
    assert.equal(list.data.snapshot.dirty, true); // never saved
    assert.equal(list.data.snapshot.latest, null);

    const saved = await call(port, "POST", "/api/sources/0/snapshots", tok, { label: "기준" });
    assert.equal(saved.status, 200);
    list = await call(port, "GET", "/api/sources/0/tcs", tok);
    assert.equal(list.data.snapshot.dirty, false);
    assert.equal(list.data.snapshot.count, 1);

    await store.write("T1", { ID: "T1", 동작: "a2" });
    await store.delete("T2");
    await store.write("T3", { ID: "T3", 동작: "c" });
    list = await call(port, "GET", "/api/sources/0/tcs", tok);
    assert.deepEqual(list.data.snapshot.diff, { added: 1, removed: 1, changed: 1 });
    assert.equal(list.data.snapshot.dirty, true);

    const id = saved.data.saved.id;
    const diff = await call(port, "GET", `/api/sources/0/snapshots/${id}/diff`, tok);
    assert.deepEqual(diff.data.fields.T1, [{ field: "동작", snapshot: "a", current: "a2" }]);

    const plan = await call(port, "POST", `/api/sources/0/snapshots/${id}/restore`, tok, {});
    assert.deepEqual([plan.data.restore, plan.data.rollback, plan.data.remove], [["T2"], ["T1"], ["T3"]]);
    assert.equal((await store.readAll()).records.get("T1")?.동작, "a2"); // preview writes nothing

    await store.write("T3", { ID: "T3", 동작: "c2" }); // changed after preview
    assert.equal((await call(port, "POST", `/api/sources/0/snapshots/${id}/restore`, tok, { apply: true, planId: plan.data.planId })).status, 409);

    const plan2 = await call(port, "POST", `/api/sources/0/snapshots/${id}/restore`, tok, {});
    const done = await call(port, "POST", `/api/sources/0/snapshots/${id}/restore`, tok, { apply: true, planId: plan2.data.planId });
    assert.equal(done.data.applied, true);
    const local = (await store.readAll()).records;
    assert.deepEqual([...local.keys()].sort(), ["T1", "T2"]);
    assert.equal(local.get("T1")?.동작, "a");
    assert.equal((await call(port, "GET", "/api/sources/0/tcs", tok)).data.snapshot.dirty, false);

    assert.equal((await call(port, "POST", `/api/sources/0/snapshots/${id}/pin`, tok, { pinned: true })).data.pinned, true);
    assert.equal((await call(port, "GET", "/api/sources/0/snapshots/bad-id/diff", tok)).status, 409);
    assert.equal((await call(port, "DELETE", `/api/sources/0/snapshots/${id}`, tok)).status, 200);
    assert.equal((await call(port, "GET", "/api/sources/0/snapshots", tok)).data.snapshots.length, 0);
  } finally {
    dash.server.close();
    await t.cleanup();
  }
});
