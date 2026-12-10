import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Config } from "../src/config.ts";
import { MemoryProvider } from "../src/provider.ts";
import { JsonStore } from "../src/store.ts";
import { applySync, planSync, SheetChangedError, SyncBlockedError } from "../src/sync.ts";

async function setup(values: string[][]) {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-sync-"));
  const cfg: Config = {
    provider: { type: "file", path: "unused" },
    sheet: "TC",
    headerRow: 1,
    idColumn: "ID",
    axes: [],
    columns: ["ID", "제목"],
    fragmentSheet: "F",
    dataDir: dir,
  };
  const provider = new MemoryProvider({ TC: values, F: [["ID", "내용"], ["pre:login", "로그인"]] });
  const store = new JsonStore(dir);
  const sync = async () => {
    const plan = await planSync(cfg, provider, store);
    await applySync(cfg, provider, store, plan);
    return plan;
  };
  return { dir, cfg, provider, store, sync, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

test("first sync pulls the sheet, later edits flow both ways cell by cell", async () => {
  const t = await setup([
    ["ID", "제목", "단계", "=수식열"],
    ["T1", "로그인", "@pre:login", "=A2"],
    ["T2", "결제", "1. 결제", ""],
  ]);
  try {
    await t.sync();
    assert.deepEqual((await t.store.readAll()).records.get("T1"), { ID: "T1", 제목: "로그인", 단계: "@pre:login", "=수식열": "=A2" });
    assert.equal((await t.store.readBase()).size, 2);

    // Person edits JSON for T1, sheet for T2, and adds T3 in JSON without the ID field.
    await t.store.write("T1", { ID: "T1", 제목: "로그인 성공", 단계: "@pre:login", "=수식열": "=A2" });
    (t.provider.sheets.get("TC") as string[][])[2]![1] = "결제 취소";
    await t.store.write("T3", { 제목: "환불" });

    const plan = await t.sync();
    assert.deepEqual(plan.merge.sheetUpdate.map((r) => r.id), ["T1"]);
    assert.deepEqual(plan.merge.sheetAdd.map((r) => r.id), ["T3"]);
    assert.deepEqual(plan.merge.jsonWrite.map((r) => r.id), ["T2"]);
    const sheet = t.provider.sheets.get("TC")!;
    assert.deepEqual(sheet[1], ["T1", "로그인 성공", "@pre:login", "=A2"]);
    assert.deepEqual(sheet[3], ["T3", "환불", "", ""]);
    assert.equal((await t.store.readAll()).records.get("T2")?.제목, "결제 취소");

    // Converged: a further sync changes nothing.
    const again = await planSync(t.cfg, t.provider, t.store);
    const m = again.merge;
    assert.equal(m.sheetUpdate.length + m.sheetAdd.length + m.jsonWrite.length + m.jsonDelete.length + m.conflicts.length, 0);
  } finally {
    await t.cleanup();
  }
});

test("apply aborts without writing when the sheet changed after planning", async () => {
  const t = await setup([
    ["ID", "제목"],
    ["T1", "a"],
  ]);
  try {
    await t.sync();
    await t.store.write("T1", { ID: "T1", 제목: "json" });
    const plan = await planSync(t.cfg, t.provider, t.store);
    (t.provider.sheets.get("TC") as string[][])[1]![1] = "someone else";
    await assert.rejects(applySync(t.cfg, t.provider, t.store, plan), SheetChangedError);
    assert.equal(t.provider.sheets.get("TC")![1]![1], "someone else");
    assert.equal((await t.store.readBase()).get("T1")?.제목, "a");
  } finally {
    await t.cleanup();
  }
});

test("JSON with a column the sheet lacks is held, not dropped or deleted", async () => {
  const t = await setup([
    ["ID", "제목"],
    ["T1", "a"],
  ]);
  try {
    await t.sync();
    await t.store.write("T1", { ID: "T1", 제목: "a", 새열: "v" });
    const plan = await t.sync();
    assert.match(plan.held.get("T1") ?? "", /새열/);
    assert.deepEqual(t.provider.sheets.get("TC")![1], ["T1", "a"]);
    assert.equal((await t.store.readAll()).records.get("T1")?.새열, "v");
    assert.deepEqual((await t.store.readBase()).get("T1"), { ID: "T1", 제목: "a" });
  } finally {
    await t.cleanup();
  }
});

test("BOM-prefixed JSON is read; an unreadable JSON file blocks apply instead of looking deleted", async () => {
  const t = await setup([
    ["ID", "제목"],
    ["T1", "a"],
    ["T2", "b"],
  ]);
  try {
    await t.sync();
    const p1 = join(t.store.tcsDir, "T1.json");
    await writeFile(p1, "﻿" + JSON.stringify({ id: "T1", fields: { ID: "T1", 제목: "bom" } }), "utf8");
    await writeFile(join(t.store.tcsDir, "T2.json"), "{ broken", "utf8");
    const plan = await planSync(t.cfg, t.provider, t.store);
    assert.equal(plan.blockers.length, 1);
    await assert.rejects(applySync(t.cfg, t.provider, t.store, plan), SyncBlockedError);
    assert.deepEqual(t.provider.sheets.get("TC")!.map((r) => r[1]), ["제목", "a", "b"]);

    await writeFile(join(t.store.tcsDir, "T2.json"), JSON.stringify({ id: "T2", fields: { ID: "T2", 제목: "b" } }), "utf8");
    await t.sync();
    assert.equal(t.provider.sheets.get("TC")![1]![1], "bom");
  } finally {
    await t.cleanup();
  }
});

test("a missing fragment tab is a notice, TestCases still sync", async () => {
  const t = await setup([
    ["ID", "제목"],
    ["T1", "a"],
  ]);
  try {
    t.provider.sheets.delete("F");
    const plan = await t.sync();
    assert.match(plan.issues.join("\n"), /조각: "F" 탭을 읽지 못해 건너뜀/);
    assert.equal((await t.store.readAll()).records.get("T1")?.제목, "a");
  } finally {
    await t.cleanup();
  }
});

test("conflicts leave both sides as they are", async () => {
  const t = await setup([
    ["ID", "제목"],
    ["T1", "a"],
  ]);
  try {
    await t.sync();
    await t.store.write("T1", { ID: "T1", 제목: "json" });
    (t.provider.sheets.get("TC") as string[][])[1]![1] = "sheet";
    const plan = await t.sync();
    assert.equal(plan.merge.conflicts.length, 1);
    assert.equal(t.provider.sheets.get("TC")![1]![1], "sheet");
    assert.equal((await t.store.readAll()).records.get("T1")?.제목, "json");
  } finally {
    await t.cleanup();
  }
});
