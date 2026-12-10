import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Config, Source } from "../src/config.ts";
import { buildPreview } from "../src/preview.ts";
import { MemoryProvider } from "../src/provider.ts";
import { JsonStore } from "../src/store.ts";
import { applySync, LocalChangedError, planSync } from "../src/sync.ts";
import { createDashboard } from "../src/web/server.ts";

async function setup(values: string[][]) {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-dash-"));
  const cfg: Config = {
    provider: { type: "file", path: "unused" },
    sources: [{ key: "", sheet: "TC", dataDir: dir }],
    headerRow: 1,
    idColumn: "ID",
    axes: [],
    columns: ["ID", "동작", "결과", "환경"],
    dataDir: dir,
  };
  const provider = new MemoryProvider({ TC: values });
  const store = new JsonStore(dir);
  const src = cfg.sources[0] as Source;
  const sync = async () => applySync(cfg, src, provider, store, await planSync(cfg, src, provider, store));
  return { dir, cfg, provider, store, src, sync, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

test("preview shows the sheet after apply, cell by cell, and what comes into JSON", async () => {
  const t = await setup([
    ["ID", "동작", "결과"],
    ["T1", "a", ""],
    ["T2", "b", ""],
    ["T3", "c", ""],
  ]);
  try {
    await t.sync();
    await t.store.write("T1", { ID: "T1", 동작: "a2", 결과: "" }); // out
    (t.provider.sheets.get("TC") as string[][])[2]![2] = "Pass"; // in
    await t.store.write("T4", { ID: "T4", 동작: "d" }); // add
    await t.store.write("T3", { ID: "T3", 동작: "c-json", 결과: "" }); // conflict with the sheet below
    (t.provider.sheets.get("TC") as string[][])[3]![1] = "c-sheet";

    const p = buildPreview(await planSync(t.cfg, t.src, t.provider, t.store), t.cfg.columns);
    assert.deepEqual(p.headers, ["ID", "동작", "결과"]);
    assert.deepEqual(p.rows.map((r) => [r.id, r.rowNumber, r.status]), [["T1", 2, "update"], ["T2", 3, "incoming"], ["T3", 4, "conflict"], ["T4", null, "add"]]);
    assert.deepEqual(p.rows[0]!.cells, [{ value: "T1" }, { value: "a2", before: "a" }, { value: "" }]);
    assert.deepEqual(p.rows[2]!.cells[1], { value: "c-sheet" }); // conflicted rows are left as they are
    assert.deepEqual(p.incoming, [{ id: "T2", kind: "write", changes: [{ field: "결과", before: "", after: "Pass" }] }]);
    assert.equal(p.conflicts.length, 1);
    assert.deepEqual(p.header, { missing: ["환경"], unknown: [] });
  } finally {
    await t.cleanup();
  }
});

test("a plan is refused once local JSON changed after it was made", async () => {
  const t = await setup([
    ["ID", "동작", "결과"],
    ["T1", "a", ""],
  ]);
  try {
    await t.sync();
    (t.provider.sheets.get("TC") as string[][])[1]![1] = "from sheet";
    const plan = await planSync(t.cfg, t.src, t.provider, t.store);
    await t.store.write("T1", { ID: "T1", 동작: "edited after preview", 결과: "" });
    await assert.rejects(applySync(t.cfg, t.src, t.provider, t.store, plan), LocalChangedError);
    assert.equal((await t.store.readAll()).records.get("T1")?.동작, "edited after preview");
  } finally {
    await t.cleanup();
  }
});

function call(port: number, method: string, path: string, opts: { token?: string; body?: unknown; host?: string; origin?: string } = {}) {
  return new Promise<{ status: number; data: any; text: string }>((resolve, reject) => {
    const body = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const req = request(
      {
        host: "127.0.0.1",
        port,
        method,
        path,
        headers: {
          host: opts.host ?? `127.0.0.1:${port}`,
          ...(opts.token ? { "x-tc2j-token": opts.token } : {}),
          ...(opts.origin ? { origin: opts.origin } : {}),
          ...(body ? { "content-type": "application/json" } : {}),
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c: string) => (text += c));
        res.on("end", () => {
          let data: any;
          try {
            data = JSON.parse(text);
          } catch {
            data = undefined;
          }
          resolve({ status: res.statusCode ?? 0, data, text });
        });
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

test("dashboard: guarded API, edit → preview → apply → history → restore", async () => {
  const t = await setup([
    ["ID", "동작", "결과"],
    ["T1", "원래", ""],
  ]);
  const dash = createDashboard(t.cfg, async () => t.provider);
  const port = await dash.listen(0);
  const tok = dash.token;
  try {
    // Page carries the token; API refuses without it, from another Host, or another Origin.
    const page = await call(port, "GET", "/");
    assert.equal(page.status, 200);
    assert.match(page.text, new RegExp(tok));
    assert.equal((await call(port, "GET", "/api/state")).status, 403);
    assert.equal((await call(port, "GET", "/api/state", { token: tok, host: `evil.example:${port}` })).status, 403);
    assert.equal((await call(port, "POST", "/api/sources/0/preview", { token: tok, origin: "http://evil.example" })).status, 403);

    const state = await call(port, "GET", "/api/state", { token: tok });
    assert.deepEqual(state.data.executionColumns, ["결과"]);
    assert.equal(state.data.sources[0].tcCount, 0);

    // First preview pulls the sheet into JSON.
    let pv = await call(port, "POST", "/api/sources/0/preview", { token: tok });
    assert.equal(pv.data.counts.jsonWrite, 1);
    let ap = await call(port, "POST", "/api/sources/0/apply", { token: tok, body: { planId: pv.data.planId } });
    assert.equal(ap.status, 200);
    assert.deepEqual(ap.data.revisions.map((r: any) => r.rev), [1]);

    // Edit in the dashboard, then a stale plan is refused.
    pv = await call(port, "POST", "/api/sources/0/preview", { token: tok });
    let put = await call(port, "PUT", "/api/sources/0/tcs/T1", { token: tok, body: { fields: { 동작: "고침", 결과: "" } } });
    assert.equal(put.status, 200);
    ap = await call(port, "POST", "/api/sources/0/apply", { token: tok, body: { planId: pv.data.planId } });
    assert.equal(ap.status, 409);

    pv = await call(port, "POST", "/api/sources/0/preview", { token: tok });
    assert.deepEqual(pv.data.rows[0].cells[1], { value: "고침", before: "원래" });
    ap = await call(port, "POST", "/api/sources/0/apply", { token: tok, body: { planId: pv.data.planId } });
    assert.equal(ap.status, 200);
    assert.deepEqual((t.provider.sheets.get("TC") as string[][])[1], ["T1", "고침", ""]);
    // A plan is used once.
    assert.equal((await call(port, "POST", "/api/sources/0/apply", { token: tok, body: { planId: pv.data.planId } })).status, 409);

    const hist = await call(port, "GET", "/api/sources/0/tcs/T1/history", { token: tok });
    assert.deepEqual(hist.data.revisions.map((r: any) => [r.rev, r.via, r.changed]), [[1, "baseline", []], [2, "json", ["동작"]]]);

    const rp = await call(port, "POST", "/api/sources/0/tcs/T1/restore", { token: tok, body: { rev: 1 } });
    assert.deepEqual(rp.data, { applied: false, changes: [{ field: "동작", before: "고침", after: "원래" }] });
    const ra = await call(port, "POST", "/api/sources/0/tcs/T1/restore", { token: tok, body: { rev: 1, apply: true } });
    assert.equal(ra.data.revision.kind, "restore");

    // New TC, list, bad input.
    assert.equal((await call(port, "POST", "/api/sources/0/tcs", { token: tok, body: { id: "T2", fields: { 동작: "새것" } } })).status, 200);
    assert.equal((await call(port, "POST", "/api/sources/0/tcs", { token: tok, body: { id: "T2", fields: {} } })).status, 409);
    assert.equal((await call(port, "POST", "/api/sources/0/tcs", { token: tok, body: { id: " bad", fields: {} } })).status, 400);
    assert.equal((await call(port, "PUT", "/api/sources/0/tcs/T2", { token: tok, body: { fields: { 동작: 3 } } })).status, 400);
    const list = await call(port, "GET", "/api/sources/0/tcs", { token: tok });
    assert.deepEqual(list.data.tcs.map((x: any) => [x.id, x.fields.동작, x.revision?.rev ?? null]), [["T1", "원래", 3], ["T2", "새것", null]]);
    assert.equal((await call(port, "GET", "/api/sources/9/tcs", { token: tok })).status, 404);
  } finally {
    dash.server.close();
    await t.cleanup();
  }
});
