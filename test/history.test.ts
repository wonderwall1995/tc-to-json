import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseConfig, type Config, type Source } from "../src/config.ts";
import { HistoryStore, restoredFields } from "../src/history.ts";
import { MemoryProvider } from "../src/provider.ts";
import { JsonStore } from "../src/store.ts";
import { applySync, planSync } from "../src/sync.ts";

async function setup(values: string[][]) {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-hist-"));
  const cfg: Config = {
    provider: { type: "file", path: "unused" },
    sources: [{ key: "", sheet: "TC", dataDir: dir }],
    headerRow: 1,
    idColumn: "ID",
    axes: [],
    columns: ["ID", "동작", "결과"],
    dataDir: dir,
  };
  const provider = new MemoryProvider({ TC: values });
  const store = new JsonStore(dir);
  const history = new HistoryStore(dir);
  const src = cfg.sources[0] as Source;
  const sync = async () => applySync(cfg, src, provider, store, await planSync(cfg, src, provider, store));
  const sheet = () => provider.sheets.get("TC") as string[][];
  return { dir, cfg, provider, store, history, sync, sheet, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

test("revisions follow definition changes only, and record which side changed", async () => {
  const t = await setup([
    ["ID", "동작", "결과"],
    ["T1", "로그인", ""],
  ]);
  try {
    let made = await t.sync();
    assert.deepEqual(made.map((r) => [r.id, r.rev, r.via]), [["T1", 1, "baseline"]]);
    assert.deepEqual((await t.history.read("T1"))[0]?.fields, { ID: "T1", 동작: "로그인" });

    // A result filled in on the sheet is an execution value: synced, but no new revision.
    t.sheet()[1]![2] = "Pass";
    made = await t.sync();
    assert.equal((await t.store.readAll()).records.get("T1")?.결과, "Pass");
    assert.deepEqual(made, []);

    t.sheet()[1]![1] = "로그인 후 이동";
    made = await t.sync();
    assert.deepEqual(made.map((r) => [r.rev, r.via]), [[2, "sheet"]]);

    await t.store.write("T1", { ID: "T1", 동작: "로그인 후 메인", 결과: "Pass" });
    made = await t.sync();
    assert.deepEqual(made.map((r) => [r.rev, r.via]), [[3, "json"]]);

    // Nothing changed: nothing recorded.
    assert.deepEqual(await t.sync(), []);
  } finally {
    await t.cleanup();
  }
});

test("a TC removed from both sides gets a deleted mark once", async () => {
  const t = await setup([
    ["ID", "동작", "결과"],
    ["T1", "a", ""],
    ["T2", "b", ""],
  ]);
  try {
    await t.sync();
    t.sheet().splice(2, 1);
    const made = await t.sync();
    assert.deepEqual(made.map((r) => [r.id, r.rev, r.kind]), [["T2", 2, "deleted"]]);
    assert.deepEqual(await t.sync(), []);
  } finally {
    await t.cleanup();
  }
});

test("separate history survives deleting and recreating the current JSON with the same TC ID", async () => {
  const t = await setup([["ID", "동작", "결과"], ["T1", "original", ""]]);
  try {
    await t.sync();
    const log = await readFile(t.history.path("T1"), "utf8");
    await t.store.delete("T1");
    assert.equal(await readFile(t.history.path("T1"), "utf8"), log);
    await t.store.write("T1", { ID: "T1", 동작: "recreated", 결과: "" });
    assert.equal((await t.history.read("T1")).length, 1); // local write alone does not record a revision
    await t.sync();
    const revisions = await t.history.read("T1");
    assert.deepEqual(revisions.map((r) => [r.rev, r.fields.동작]), [[1, "original"], [2, "recreated"]]);
    assert.deepEqual(await t.history.read("new-id"), []);
  } finally { await t.cleanup(); }
});

test("restore keeps execution values, and the next sync carries it to the sheet", async () => {
  const t = await setup([
    ["ID", "동작", "결과"],
    ["T1", "원래 동작", ""],
  ]);
  try {
    await t.sync();
    t.sheet()[1]![1] = "망가진 동작";
    t.sheet()[1]![2] = "Fail";
    await t.sync();

    const [r1] = await t.history.read("T1");
    const current = (await t.store.readAll()).records.get("T1");
    const next = restoredFields(current, r1!, ["결과"]);
    assert.deepEqual(next, { ID: "T1", 동작: "원래 동작", 결과: "Fail" });
    await t.store.write("T1", next);
    await t.history.append({ kind: "restore", from: 1, fields: { ID: "T1", 동작: "원래 동작" } }, "T1");

    // The restored JSON is a JSON-side edit: the sheet row follows, and history already matches.
    const made = await t.sync();
    assert.deepEqual(t.sheet()[1], ["T1", "원래 동작", "Fail"]);
    assert.deepEqual(made, []);
    assert.deepEqual((await t.history.read("T1")).map((r) => [r.rev, r.kind]), [[1, "sync"], [2, "sync"], [3, "restore"]]);
  } finally {
    await t.cleanup();
  }
});

test("restoring a revision brings back a deleted TC as a new sheet row", async () => {
  const t = await setup([
    ["ID", "동작", "결과"],
    ["T1", "a", ""],
    ["T2", "b", ""],
  ]);
  try {
    await t.sync();
    t.sheet().splice(2, 1);
    await t.sync();
    const [r1] = await t.history.read("T2");
    await t.store.write("T2", restoredFields(undefined, r1!, ["결과"]));
    await t.sync();
    assert.deepEqual(t.sheet()[2], ["T2", "b", ""]);
    assert.deepEqual((await t.history.read("T2")).map((r) => [r.rev, r.kind]), [[1, "sync"], [2, "deleted"], [3, "sync"]]);
  } finally {
    await t.cleanup();
  }
});

test("TC JSON carries schemaVersion; an unknown version blocks instead of looking deleted", async () => {
  const t = await setup([
    ["ID", "동작", "결과"],
    ["T1", "a", ""],
  ]);
  try {
    await t.sync();
    const text = await readFile(join(t.dir, "tcs", "T1.json"), "utf8");
    assert.equal((JSON.parse(text) as { schemaVersion: number }).schemaVersion, 1);

    await writeFile(join(t.dir, "tcs", "T1.json"), JSON.stringify({ schemaVersion: 2, id: "T1", fields: {} }), "utf8");
    const plan = await planSync(t.cfg, t.cfg.sources[0]!, t.provider, t.store);
    assert.equal(plan.blockers.length, 1);
    assert.match(plan.issues.join("\n"), /schemaVersion 2/);

    // Files written before schemaVersion existed still read.
    await writeFile(join(t.dir, "tcs", "T1.json"), JSON.stringify({ id: "T1", fields: { ID: "T1", 동작: "a" } }), "utf8");
    assert.equal((await t.store.readAll()).issues.length, 0);
  } finally {
    await t.cleanup();
  }
});

test("a broken history line is reported, not skipped", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-hist-"));
  try {
    const h = new HistoryStore(dir);
    await h.append({ kind: "sync", via: "baseline", fields: { ID: "T1" } }, "T1");
    await writeFile(h.path("T1"), (await readFile(h.path("T1"), "utf8")) + "{not json\n", "utf8");
    await assert.rejects(h.read("T1"), /:2: 이력 줄을 읽지 못함/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("config executionColumns defaults to 결과 and is validated", () => {
  const raw = { provider: { type: "file", path: "x" }, sheet: "TC", idColumn: "ID" };
  assert.deepEqual(parseConfig(raw, "/").executionColumns, ["결과"]);
  assert.deepEqual(parseConfig({ ...raw, executionColumns: [] }, "/").executionColumns, []);
  assert.throws(() => parseConfig({ ...raw, executionColumns: ["ID"] }, "/"), /ID 열/);
  assert.throws(() => parseConfig({ ...raw, executionColumns: "결과" }, "/"), /executionColumns/);
  assert.equal(parseConfig(raw, "/").deleteGuard, 5);
  assert.equal(parseConfig({ ...raw, deleteGuard: 0 }, "/").deleteGuard, 0);
  assert.throws(() => parseConfig({ ...raw, deleteGuard: -1 }, "/"), /deleteGuard/);
  assert.throws(() => parseConfig({ ...raw, deleteGuard: 1.5 }, "/"), /deleteGuard/);
});
