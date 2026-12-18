import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseConfig, type Config, type Source } from "../src/config.ts";
import { buildPreview } from "../src/preview.ts";
import { MemoryProvider } from "../src/provider.ts";
import { JsonStore } from "../src/store.ts";
import { applySync, LocalChangedError, MassDeleteError, planSync } from "../src/sync.ts";
import { createDashboard } from "../src/web/server.ts";

test("protected sheets require a fresh payload-bound JSON confirmation; sheet apply and unknown status are blocked", async () => {
  const t = await setup([["ID", "동작"], ["T1", "before"]]); await t.sync();
  let unknown = false;
  const provider = Object.assign(t.provider, { sheetProtection: async () => { if (unknown) throw new Error("offline"); return { protected: true, warningOnly: true }; } });
  const dash = createDashboard(t.cfg, async () => provider), port = await dash.listen(0), path = "/api/sources/0/tcs/T1";
  const body = { fields: { ID: "T1", 동작: "after" } };
  const put = (confirmation?: string, value: unknown = body) => call(port, "PUT", path, { token: dash.token, body: value, confirmation });
  try {
    assert.equal((await call(port, "GET", "/api/state", { token: dash.token })).data.sources[0].protection.protected, true);
    const denied = await put(); assert.equal(denied.status, 428);
    assert.equal((await t.store.readAll()).records.get("T1")?.동작, "before");
    const changed = await put(denied.data.protectedConfirmation, { fields: { 동작: "different" } }); assert.equal(changed.status, 428);
    const fresh = await put(); assert.equal((await put(fresh.data.protectedConfirmation)).status, 200);
    assert.equal((await t.store.readAll()).records.get("T1")?.동작, "after");
    assert.equal((await put(fresh.data.protectedConfirmation)).status, 428); // cannot reuse consent
    assert.equal((await call(port, "POST", "/api/sources/0/apply", { token: dash.token, body: {} })).status, 423);
    assert.equal((await call(port, "POST", "/api/init", { token: dash.token, body: { apply: true } })).status, 423);
    assert.equal((await call(port, "DELETE", path, { token: dash.token })).status, 405);
    assert.equal((await t.store.readAll()).records.get("T1")?.동작, "after");
    const rowRequest = await call(port, "POST", "/api/sources/0/rows", { token: dash.token, body: {} });
    assert.equal(rowRequest.status, 428);
    const rowAdded = await call(port, "POST", "/api/sources/0/rows", { token: dash.token, body: {}, confirmation: rowRequest.data.protectedConfirmation });
    assert.equal(rowAdded.status, 200);
    assert.deepEqual((await t.store.readAll()).records.get(rowAdded.data.id), { ID: rowAdded.data.id });
    unknown = true;
    assert.equal((await call(port, "POST", "/api/sources/0/tcs", { token: dash.token, body: { id: "X" } })).status, 423);
    assert.equal((await call(port, "GET", "/api/state", { token: dash.token })).data.sources[0].protection.protected, null);
    assert.equal(t.provider.sheets.get("TC")![1]![1], "before");
  } finally { dash.server.close(); await t.cleanup(); }
});

test("registered hidden ranges bind names and IDs, reject stale layouts, preserve overlaps and manual settings", async () => {
  const t = await setup([["ID", "동작", "결과", "환경"], ["T1", "a", "Pass", "DEV"], ["T2", "b", "", "DEV"]]); await t.sync();
  const dash = createDashboard(t.cfg, async () => t.provider), port = await dash.listen(0), path = "/api/sources/0/view/ranges";
  const req = (method: string, suffix = "", body?: unknown) => call(port, method, path + suffix, { token: dash.token, body });
  try {
    const layout = (await req("GET")).data;
    const columns = await req("POST", "", { axis: "columns", from: 2, to: 3, layoutId: layout.layoutId });
    assert.equal(columns.status, 200);
    const shown = await call(port, "POST", "/api/sources/0/view/hidden", { token: dash.token, body: { column: "동작", hidden: false } });
    assert.deepEqual(shown.data.hiddenRanges[0].targets, ["결과"]);
    await req("DELETE", "/" + shown.data.hiddenRanges[0].id);
    assert.equal((await req("POST", "", { axis: "columns", from: 1, to: 2, layoutId: layout.layoutId })).status, 400);
    const first = await req("POST", "", { axis: "rows", from: 1, to: 2, layoutId: layout.layoutId }); assert.equal(first.status, 200);
    const second = await req("POST", "", { axis: "rows", from: 2, to: 2, layoutId: layout.layoutId }); assert.equal(second.status, 200);
    assert.deepEqual(second.data.hiddenRanges[0].targets, ["T1", "T2"]);
    const remaining = await req("DELETE", "/" + first.data.hiddenRanges[0].id); assert.equal(remaining.data.hiddenRanges.length, 1);
    assert.deepEqual(remaining.data.hiddenRanges[0].targets, ["T2"]);
    await call(port, "POST", "/api/sources/0/view/hidden", { token: dash.token, body: { column: "환경", hidden: true } });
    assert.equal((await req("GET")).data.view.hiddenRanges.length, 1);
    await t.store.write("T3", { ID: "T3" });
    assert.equal((await req("POST", "", { axis: "rows", from: 1, to: 1, layoutId: layout.layoutId })).status, 409);
    assert.equal((await t.store.readAll()).records.get("T1")?.동작, "a");
  } finally { dash.server.close(); await t.cleanup(); }
});

test("R+ adds one empty row, preserves its order and blank rows through save/import, and retires bulk add", async () => {
  const t = await setup([["ID", "동작"], ["T1", "keep"]]); await t.sync();
  await t.store.write("A", { ID: "A" }); // leading empty row
  const dash = createDashboard(t.cfg, async () => t.provider), port = await dash.listen(0);
  const req = (path: string, body: unknown) => call(port, "POST", `/api/sources/0/${path}`, { token: dash.token, body });
  try {
    assert.equal((await req("manage", { action: "add", ids: ["X", "Y"] })).status, 405);
    assert.equal((await req("rows", { count: 2 })).status, 400);
    const first = await req("rows", {}); assert.equal(first.status, 200);
    assert.deepEqual((await t.store.readAll()).records.get(first.data.id), { ID: first.data.id });
    const second = await req("rows", {});
    await call(port, "PUT", `/api/sources/0/tcs/${second.data.id}`, { token: dash.token, body: { fields: { 동작: "value" } } });
    const third = await req("rows", {});
    const list = () => call(port, "GET", "/api/sources/0/tcs", { token: dash.token });
    assert.deepEqual((await list()).data.tcs.map((tc: any) => tc.id), ["A", "T1", first.data.id, second.data.id, third.data.id]);
    const saved = await req("snapshots", { label: "with blanks" }); assert.equal(saved.status, 200);
    const records = [...(await t.store.readAll()).records].map(([id, fields]) => ({ id, fields }));
    const plan = await req("import", { records });
    assert.equal((await req("import", { records, apply: true, planId: plan.data.planId })).status, 200);
    assert.equal((await t.store.readAll()).records.size, 5); // leading, middle and trailing empty rows survive
    const pair = await Promise.all([req("rows", {}), req("rows", {})]);
    assert.equal(new Set(pair.map((r) => r.data.id)).size, 2);
    assert.equal((await t.store.readAll()).records.size, 7);
    assert.equal((await call(port, "DELETE", `/api/sources/0/tcs/${first.data.id}`, { token: dash.token })).status, 405);
    assert.equal((await call(port, "POST", "/api/sources/0/rows", { body: {} })).status, 403);
    assert.equal(t.provider.sheets.get("TC")![1]![1], "keep");
  } finally { dash.server.close(); await t.cleanup(); }
});

test("row display persists without changing TC; common column rename preserves values and rejects collisions", async () => {
  const t = await setup([["ID", "동작", "결과", "환경"], ["T1", "keep", "Pass", "DEV"]]);
  await t.sync();
  const raw = { provider: { type: "file", path: "unused" }, sheet: "TC", dataDir: t.dir, idColumn: "ID", headerRow: 1, columns: ["ID", "동작", "결과", "환경"], axes: ["환경"], executionColumns: ["결과"] };
  const configPath = join(t.dir, "config.json"); await writeFile(configPath, JSON.stringify(raw));
  const dash = createDashboard(parseConfig(raw, t.dir), async () => t.provider, { configPath }), port = await dash.listen(0);
  const req = (path: string, body: unknown) => call(port, "POST", path, { token: dash.token, body });
  try {
    assert.equal((await req("/api/sources/0/view/rows", { id: "T1", hidden: true })).status, 200);
    const view = await req("/api/sources/0/view/hidden", { column: "동작", hidden: true });
    assert.deepEqual(view.data.hiddenRows, ["T1"]);
    assert.equal((await t.store.readAll()).records.get("T1")?.동작, "keep");
    const metadata = await call(port, "GET", "/api/columns", { token: dash.token });
    assert.equal(metadata.data.provider, undefined);
    assert.equal((await req("/api/columns", { from: "동작", to: "환경" })).status, 409);
    assert.equal((await req("/api/columns", { from: "동작", to: "행동" })).status, 200);
    const renamedView = JSON.parse(await readFile(join(t.dir, "view.json"), "utf8"));
    assert.deepEqual(renamedView.hiddenColumns, ["행동"]);
    assert.deepEqual(renamedView.hiddenRows, ["T1"]);
    const fields = (await t.store.readAll()).records.get("T1")!;
    assert.equal(fields.행동, "keep"); assert.equal(fields.동작, undefined); assert.equal(fields.결과, "Pass");
    assert.ok(JSON.parse(await readFile(configPath, "utf8")).columns.includes("행동"));
    assert.equal((await req("/api/columns", { from: "ID", to: "식별자" })).status, 200);
    assert.equal((await t.store.readAll()).records.get("T1")?.식별자, "T1");
    assert.equal(JSON.parse(await readFile(configPath, "utf8")).idColumn, "식별자");
    assert.equal(t.provider.sheets.get("TC")![0]![1], "동작");
  } finally { dash.server.close(); await t.cleanup(); }
});

test("common rename preflights every Suite before writing and updates all Suites", async () => {
  const t = await setup([["ID", "동작"]]);
  const raw = { provider: { type: "file", path: "unused" }, sources: [{ key: "a", sheet: "A" }, { key: "b", sheet: "B" }], dataDir: t.dir, idColumn: "ID", headerRow: 1, columns: ["ID", "동작"], axes: [] };
  const cfg = parseConfig(raw, t.dir), configPath = join(t.dir, "config.json");
  const a = new JsonStore(cfg.sources[0]!.dataDir), b = new JsonStore(cfg.sources[1]!.dataDir);
  await a.write("T1", { ID: "T1", 동작: "a" }); await b.write("T2", { ID: "T2", 동작: "b", 행동: "collision" });
  await writeFile(configPath, JSON.stringify(raw));
  const dash = createDashboard(cfg, async () => t.provider, { configPath }), port = await dash.listen(0);
  const renameColumn = () => call(port, "POST", "/api/columns", { token: dash.token, body: { from: "동작", to: "행동" } });
  try {
    assert.equal((await renameColumn()).status, 409);
    assert.equal((await a.readAll()).records.get("T1")?.동작, "a");
    await b.write("T2", { ID: "T2", 동작: "b" });
    assert.equal((await renameColumn()).status, 200);
    assert.equal((await a.readAll()).records.get("T1")?.행동, "a");
    assert.equal((await b.readAll()).records.get("T2")?.행동, "b");
  } finally { dash.server.close(); await t.cleanup(); }
});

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

function call(port: number, method: string, path: string, opts: { token?: string; body?: unknown; host?: string; origin?: string; confirmation?: string } = {}) {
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
          ...(opts.confirmation ? { "x-tc2j-protected-confirm": opts.confirmation } : {}),
          ...(opts.origin ? { origin: opts.origin } : {}),
          ...(body ? { "content-type": "application/json", "content-length": Buffer.byteLength(body) } : {}),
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
    assert.ok(page.text.includes(tok));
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

test("deleting more JSON than deleteGuard needs the exact count, in sync and in the dashboard", async () => {
  const rows = [["ID", "동작", "결과"], ...Array.from({ length: 5 }, (_, i) => [`T${i + 1}`, `a${i}`, ""])];
  const t = await setup(rows);
  t.cfg.deleteGuard = 2;
  const dash = createDashboard(t.cfg, async () => t.provider);
  const port = await dash.listen(0);
  const tok = dash.token;
  try {
    await t.sync();
    const sheet = t.provider.sheets.get("TC") as string[][];
    sheet.splice(1, 3); // T1..T3 gone from the sheet

    const plan = await planSync(t.cfg, t.src, t.provider, t.store);
    assert.deepEqual(plan.deletes, { count: 3, limit: 2, needsConfirm: true });
    await assert.rejects(applySync(t.cfg, t.src, t.provider, t.store, plan), MassDeleteError);
    await assert.rejects(applySync(t.cfg, t.src, t.provider, t.store, plan, { allowDeletes: 2 }), /받은 값 2/);
    assert.equal((await t.store.readAll()).records.size, 5);

    const pv = await call(port, "POST", "/api/sources/0/preview", { token: tok });
    assert.equal(pv.data.deletes.needsConfirm, true);
    assert.equal((await call(port, "POST", "/api/sources/0/apply", { token: tok, body: { planId: pv.data.planId } })).status, 409);
    // The plan survives a missing count, so the owner can confirm and retry.
    const ok = await call(port, "POST", "/api/sources/0/apply", { token: tok, body: { planId: pv.data.planId, allowDeletes: 3 } });
    assert.equal(ok.status, 200);
    assert.deepEqual([...(await t.store.readAll()).records.keys()], ["T4", "T5"]);
    assert.deepEqual(ok.data.revisions.map((r: any) => [r.id, r.kind]), [["T1", "deleted"], ["T2", "deleted"], ["T3", "deleted"]]);

    // At or under the guard nothing is asked.
    sheet.splice(1, 1);
    const small = await planSync(t.cfg, t.src, t.provider, t.store);
    assert.equal(small.deletes.needsConfirm, false);
    await applySync(t.cfg, t.src, t.provider, t.store, small);
  } finally {
    dash.server.close();
    await t.cleanup();
  }
});

test("dashboard: register and unregister tabs in the config file, then prepare tabs and headers", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-dash2-"));
  try {
    const configPath = join(dir, "c.json");
    const raw = { provider: { type: "file", path: "sheet.json" }, idColumn: "ID", columns: ["ID", "동작"], sources: [{ key: "a", sheet: "A" }], memo: "keep me" };
    await writeFile(configPath, JSON.stringify(raw));
    const provider = new MemoryProvider({ A: [["ID"], ["T1"]] });
    const cfg = parseConfig(raw, dir);
    const dash = createDashboard(cfg, async () => provider, { configPath });
    const port = await dash.listen(0);
    const tok = dash.token;
    try {
      assert.equal((await call(port, "GET", "/api/state", { token: tok })).data.configEditable, true);
      // Bad entries are refused by the config parser and nothing is written.
      assert.equal((await call(port, "POST", "/api/sources", { token: tok, body: { key: "a", sheet: "B" } })).status, 400);
      assert.equal((await call(port, "POST", "/api/sources", { token: tok, body: { key: "b/x", sheet: "B" } })).status, 400);
      const add = await call(port, "POST", "/api/sources", { token: tok, body: { key: "b", sheet: "B" } });
      assert.equal(add.status, 200);
      const saved = JSON.parse(await readFile(configPath, "utf8"));
      assert.deepEqual(saved.sources, [{ key: "a", sheet: "A" }, { key: "b", sheet: "B" }]);
      assert.equal(saved.memo, "keep me");
      assert.deepEqual((await call(port, "GET", "/api/state", { token: tok })).data.sources.map((s: any) => s.key), ["a", "b"]);

      // init: preview, a change in between is refused, then apply.
      let pv = await call(port, "POST", "/api/init", { token: tok, body: {} });
      assert.deepEqual(pv.data.tabs.map((x: any) => [x.sheet, x.create, x.added]), [["A", false, ["동작"]], ["B", true, ["ID", "동작"]]]);
      provider.sheets.get("A")![0]!.push("남의 열");
      assert.equal((await call(port, "POST", "/api/init", { token: tok, body: { apply: true, planId: pv.data.planId } })).status, 409);
      assert.equal(provider.sheets.has("B"), false);
      pv = await call(port, "POST", "/api/init", { token: tok, body: {} });
      assert.equal((await call(port, "POST", "/api/init", { token: tok, body: { apply: true, planId: pv.data.planId } })).status, 200);
      assert.deepEqual(provider.sheets.get("A")![0], ["ID", "남의 열", "동작"]);
      assert.deepEqual(provider.sheets.get("B")![0], ["ID", "동작"]);
      assert.deepEqual(provider.sheets.get("A")![1], ["T1"]);

      // Unregister needs the matching key; the last tab stays.
      assert.equal((await call(port, "DELETE", "/api/sources/0", { token: tok, body: { key: "b" } })).status, 409);
      assert.equal((await call(port, "DELETE", "/api/sources/0", { token: tok, body: { key: "a" } })).status, 200);
      assert.deepEqual(JSON.parse(await readFile(configPath, "utf8")).sources, [{ key: "b", sheet: "B" }]);
      assert.equal((await call(port, "DELETE", "/api/sources/0", { token: tok, body: { key: "b" } })).status, 409);
    } finally {
      dash.server.close();
    }
    // Without a config path, or with a single "sheet" config, registering is refused.
    const single = { provider: { type: "file", path: "sheet.json" }, idColumn: "ID", sheet: "A" };
    await writeFile(configPath, JSON.stringify(single));
    for (const opts of [{}, { configPath }]) {
      const d = createDashboard(parseConfig(single, dir), async () => provider, opts);
      const p = await d.listen(0);
      try {
        assert.equal((await call(p, "POST", "/api/sources", { token: d.token, body: { key: "b", sheet: "B" } })).status, 409);
      } finally {
        d.server.close();
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("dashboard apply needs the cleared-cell count past clearGuard", async () => {
  const rows = [["ID", "동작", "비고"], ...Array.from({ length: 3 }, (_, i) => [`T${i + 1}`, `a${i}`, `n${i}`])];
  const t = await setup(rows);
  t.cfg.clearGuard = 1;
  const dash = createDashboard(t.cfg, async () => t.provider);
  const port = await dash.listen(0);
  const tok = dash.token;
  try {
    await t.sync();
    const sheet = t.provider.sheets.get("TC") as string[][];
    for (let r = 1; r <= 3; r++) sheet[r]![2] = "";
    const pv = await call(port, "POST", "/api/sources/0/preview", { token: tok });
    assert.deepEqual([pv.data.clears.count, pv.data.clears.needsConfirm], [3, true]);
    assert.equal((await call(port, "POST", "/api/sources/0/apply", { token: tok, body: { planId: pv.data.planId, allowClears: 2 } })).status, 409);
    assert.equal((await call(port, "POST", "/api/sources/0/apply", { token: tok, body: { planId: pv.data.planId, allowClears: 3 } })).status, 200);
    assert.equal((await t.store.readAll()).records.get("T1")?.비고, "");
  } finally {
    dash.server.close();
    await t.cleanup();
  }
});
function getRaw(port: number, path: string) {
  return new Promise<{ status: number; type: string | undefined; body: Buffer }>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, method: "GET", path, headers: { host: `127.0.0.1:${port}` } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, type: res.headers["content-type"], body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("dashboard: UI inspector only with dev, Pretendard font served as binary", async () => {
  const t = await setup([["ID", "동작", "결과"]]);
  const plain = createDashboard(t.cfg, async () => t.provider);
  const dev = createDashboard(t.cfg, async () => t.provider, { dev: true });
  const [pp, dp] = [await plain.listen(0), await dev.listen(0)];
  try {
    const page = await call(pp, "GET", "/");
    assert.doesNotMatch(page.text, /inspector\.(js|css)/);
    assert.doesNotMatch(page.text, /TC2J_DEV/);
    assert.equal((await call(pp, "GET", "/inspector.js")).status, 404);
    assert.equal((await call(pp, "GET", "/help.js")).status, 200); // help is not dev-only

    const devPage = await call(dp, "GET", "/");
    assert.match(devPage.text, /src="\/inspector\.js"/);
    assert.match(devPage.text, /href="\/inspector\.css"/);
    const js = await getRaw(dp, "/inspector.js");
    assert.equal(js.status, 200);
    assert.match(js.type ?? "", /text\/javascript/);

    const font = await getRaw(pp, "/fonts/PretendardVariable.woff2");
    assert.equal(font.status, 200);
    assert.equal(font.type, "font/woff2");
    assert.equal(font.body.subarray(0, 4).toString("latin1"), "wOF2");
  } finally {
    plain.server.close();
    dev.server.close();
    await t.cleanup();
  }
});

test("dashboard import: preview add/update/same/invalid, apply only the previewed plan", async () => {
  const t = await setup([
    ["ID", "동작", "결과"],
    ["T1", "a", ""],
  ]);
  await t.sync();
  const dash = createDashboard(t.cfg, async () => t.provider);
  const port = await dash.listen(0);
  const tok = dash.token;
  try {
    const records = [
      { name: "t1.json", schemaVersion: 1, id: "T1", fields: { ID: "T1", 동작: "a2", 결과: "" } },
      { name: "t2.json", id: "T2", fields: { 동작: "b" } },
      { name: "same.json", id: "T2", fields: { 동작: "dup" } },
      { name: "bad.json", schemaVersion: 9, id: "T3", fields: {} },
      { name: "nofields.json", id: "T4" },
    ];
    const plan = await call(port, "POST", "/api/sources/0/import", { token: tok, body: { records } });
    assert.equal(plan.status, 200);
    assert.deepEqual(plan.data.counts, { add: 1, update: 1, same: 0, invalid: 3 });
    assert.deepEqual(plan.data.items.map((x: any) => [x.name, x.action]), [["t1.json", "update"], ["t2.json", "add"], ["same.json", "invalid"], ["bad.json", "invalid"], ["nofields.json", "invalid"]]);
    assert.deepEqual(plan.data.items[0].changed, ["동작"]);
    assert.equal((await t.store.readAll()).records.get("T1")?.동작, "a"); // preview writes nothing

    // A change after the preview refuses the apply.
    await t.store.write("T1", { ID: "T1", 동작: "edited", 결과: "" });
    const stale = await call(port, "POST", "/api/sources/0/import", { token: tok, body: { records, apply: true, planId: plan.data.planId } });
    assert.equal(stale.status, 409);
    assert.equal((await t.store.readAll()).records.has("T2"), false);

    const again = await call(port, "POST", "/api/sources/0/import", { token: tok, body: { records } });
    const done = await call(port, "POST", "/api/sources/0/import", { token: tok, body: { records, apply: true, planId: again.data.planId } });
    assert.equal(done.status, 200);
    assert.equal(done.data.applied, 2);
    const local = (await t.store.readAll()).records;
    assert.equal(local.get("T1")?.동작, "a2");
    assert.deepEqual(local.get("T2"), { 동작: "b", ID: "T2" });

    // Importing the same content again changes nothing.
    const same = await call(port, "POST", "/api/sources/0/import", { token: tok, body: { records: records.slice(0, 2) } });
    assert.deepEqual(same.data.counts, { add: 0, update: 0, same: 2, invalid: 0 });
    assert.equal((await call(port, "POST", "/api/sources/0/import", { body: { records } })).status, 403); // token required
  } finally {
    dash.server.close();
    await t.cleanup();
  }
});

test("dashboard: TC list carries Health; CONFLICTED appears only after a Preview reads the sheet", async () => {
  const t = await setup([
    ["ID", "동작", "결과", "맥락"],
    ["T1", "원래", "", '{"status":"deprecated"}'],
    ["T2", "원래", "", '{"memo":"근거 없음"}'],
  ]);
  t.cfg.contextColumn = "맥락";
  t.cfg.cedDir = join(t.dir, "no-ced");
  await t.sync();
  const dash = createDashboard(t.cfg, async () => t.provider);
  const port = await dash.listen(0);
  const tok = dash.token;
  try {
    let list = await call(port, "GET", "/api/sources/0/tcs", { token: tok });
    const state = (id: string) => list.data.tcs.find((x: any) => x.id === id).health.state;
    assert.equal(state("T1"), "DEPRECATED");
    assert.equal(state("T2"), "VALID");
    assert.deepEqual(list.data.health, { sheetRead: false, cedNotes: 0 });

    // Same cell edited on both sides -> conflict, known once the Suite is previewed.
    await call(port, "PUT", "/api/sources/0/tcs/T2", { token: tok, body: { fields: { 동작: "JSON 수정", 결과: "", 맥락: '{"memo":"근거 없음"}' } } });
    t.provider.sheets.get("TC")![2]![1] = "시트 수정";
    list = await call(port, "GET", "/api/sources/0/tcs", { token: tok });
    assert.equal(state("T2"), "VALID");
    await call(port, "POST", "/api/sources/0/preview", { token: tok });
    list = await call(port, "GET", "/api/sources/0/tcs", { token: tok });
    assert.equal(state("T2"), "CONFLICTED");
    assert.equal(list.data.health.sheetRead, true);
  } finally {
    dash.server.close();
    await t.cleanup();
  }
});

test("dashboard view: hide a column per Suite in view.json without touching JSON or the sheet", async () => {
  const t = await setup([
    ["ID", "동작", "결과"],
    ["T1", "a", "Pass"],
  ]);
  await t.sync();
  const dash = createDashboard(t.cfg, async () => t.provider);
  const port = await dash.listen(0);
  const tok = dash.token;
  try {
    let list = await call(port, "GET", "/api/sources/0/tcs", { token: tok });
    assert.deepEqual(list.data.view, { hiddenColumns: [] });

    const hide = await call(port, "POST", "/api/sources/0/view/hidden", { token: tok, body: { column: "결과", hidden: true } });
    assert.equal(hide.status, 200);
    assert.deepEqual(hide.data, { hiddenColumns: ["결과"] });
    assert.deepEqual(JSON.parse(await readFile(join(t.dir, "view.json"), "utf8")), { schemaVersion: 1, hiddenColumns: ["결과"] });
    list = await call(port, "GET", "/api/sources/0/tcs", { token: tok });
    assert.deepEqual(list.data.view, { hiddenColumns: ["결과"] });
    assert.equal(list.data.tcs[0].fields.결과, "Pass"); // display only: the value stays
    const p = await call(port, "POST", "/api/sources/0/preview", { token: tok });
    assert.deepEqual(p.data.headers, ["ID", "동작", "결과"]); // and the sheet keeps the column
    assert.equal(p.data.counts.sheetUpdate + p.data.counts.jsonWrite, 0);

    assert.equal((await call(port, "POST", "/api/sources/0/view/hidden", { token: tok, body: { column: "ID", hidden: true } })).status, 400);
    assert.equal((await call(port, "POST", "/api/sources/0/view/hidden", { token: tok, body: { column: " " } })).status, 400);
    assert.equal((await call(port, "POST", "/api/sources/0/view/hidden", { body: { column: "동작" } })).status, 403);

    const show = await call(port, "POST", "/api/sources/0/view/hidden", { token: tok, body: { column: "결과", hidden: false } });
    assert.deepEqual(show.data, { hiddenColumns: [] });

    await writeFile(join(t.dir, "view.json"), "{broken", "utf8");
    list = await call(port, "GET", "/api/sources/0/tcs", { token: tok });
    assert.equal(list.status, 200); // a broken view.json shows every column instead of failing the list
    assert.deepEqual(list.data.view.hiddenColumns, []);
    assert.match(list.data.view.error, /view\.json/);
  } finally {
    dash.server.close();
    await t.cleanup();
  }
});

test("dashboard coverage: classify this Suite's cells and declare a cell not applicable", async () => {
  const t = await setup([
    ["ID", "동작", "결과", "맥락", "기능", "환경"],
    ["T1", "a", "", "", "결제", "DEV"],
    ["T2", "a", "", "", "결제", "LIVE"],
    ["T3", "a", "", "", "조회", "DEV"],
    ["T4", "a", "", '{"status":"deprecated"}', "조회", "LIVE"],
  ]);
  t.cfg.contextColumn = "맥락";
  t.cfg.axes = ["기능", "환경"];
  await t.sync();
  const dash = createDashboard(t.cfg, async () => t.provider);
  const port = await dash.listen(0);
  const tok = dash.token;
  try {
    const get = () => call(port, "GET", `/api/sources/0/coverage?a=${encodeURIComponent("기능")}&b=${encodeURIComponent("환경")}`, { token: tok });
    let cov = await get();
    assert.equal(cov.status, 200);
    assert.deepEqual(cov.data.gaps, [["조회", "LIVE"]]);
    assert.deepEqual(cov.data.deprecated, ["T4"]);
    assert.equal((await call(port, "GET", "/api/sources/0/coverage?a=x&b=x", { token: tok })).status, 400);

    const mark = await call(port, "POST", "/api/coverage/not-applicable", { token: tok, body: { axes: ["기능", "환경"], cell: ["조회", "LIVE"], reason: "운영 조회 없음", on: true } });
    assert.equal(mark.status, 200);
    cov = await get();
    assert.deepEqual(cov.data.gaps, []);
    assert.equal(cov.data.cells.find((c: any) => c.a === "조회" && c.b === "LIVE").kind, "not-applicable");
    assert.equal((await call(port, "POST", "/api/coverage/not-applicable", { token: tok, body: { axes: ["기능"], cell: ["조회", "LIVE"] } })).status, 400);
    await call(port, "POST", "/api/coverage/not-applicable", { token: tok, body: { axes: ["기능", "환경"], cell: ["조회", "LIVE"], on: false } });
    assert.deepEqual((await get()).data.gaps, [["조회", "LIVE"]]);
  } finally {
    dash.server.close();
    await t.cleanup();
  }
});
