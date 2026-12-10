import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Config, Source } from "../src/config.ts";
import { MemoryProvider } from "../src/provider.ts";
import { JsonStore } from "../src/store.ts";
import { applySync, MassClearError, planSync } from "../src/sync.ts";

const ROWS = 7;

async function setup(clearGuard?: number) {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-clear-"));
  const cfg: Config = {
    provider: { type: "file", path: "unused" },
    sources: [{ key: "", sheet: "TC", dataDir: dir }],
    headerRow: 1,
    idColumn: "ID",
    axes: [],
    columns: ["ID", "동작", "비고", "결과"],
    dataDir: dir,
    ...(clearGuard === undefined ? {} : { clearGuard }),
  };
  const values = [["ID", "동작", "비고", "결과"], ...Array.from({ length: ROWS }, (_, i) => [`T${i + 1}`, `act${i + 1}`, `note${i + 1}`, "Pass"])];
  const provider = new MemoryProvider({ TC: values });
  const store = new JsonStore(dir);
  const src = cfg.sources[0] as Source;
  const plan = () => planSync(cfg, src, provider, store);
  await applySync(cfg, src, provider, store, await plan());
  const sheet = () => provider.sheets.get("TC") as string[][];
  return { cfg, src, provider, store, plan, sheet, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

test("emptying a column in the sheet past clearGuard needs the exact count; nothing is written before", async () => {
  const t = await setup();
  try {
    for (let r = 1; r <= ROWS; r++) t.sheet()[r]![2] = "";
    const plan = await t.plan();
    assert.equal(plan.clears.count, ROWS);
    assert.equal(plan.clears.needsConfirm, true);
    assert.deepEqual(plan.clears.cells[0], { id: "T1", field: "비고", side: "json", before: "note1" });

    await assert.rejects(applySync(t.cfg, t.src, t.provider, t.store, plan), MassClearError);
    await assert.rejects(applySync(t.cfg, t.src, t.provider, t.store, plan, { allowClears: ROWS - 1 }), MassClearError);
    assert.equal((await t.store.readAll()).records.get("T1")?.비고, "note1");

    await applySync(t.cfg, t.src, t.provider, t.store, plan, { allowClears: ROWS });
    assert.equal((await t.store.readAll()).records.get("T1")?.비고, "");
  } finally {
    await t.cleanup();
  }
});

test("emptying fields in JSON is counted on the sheet side; under the guard it applies without a count", async () => {
  const t = await setup(10);
  try {
    for (let i = 1; i <= ROWS; i++) await t.store.write(`T${i}`, { ID: `T${i}`, 동작: `act${i}`, 비고: "", 결과: "Pass" });
    const plan = await t.plan();
    assert.equal(plan.clears.count, ROWS);
    assert.ok(plan.clears.cells.every((c) => c.side === "sheet" && c.field === "비고"));
    assert.equal(plan.clears.needsConfirm, false);
    await applySync(t.cfg, t.src, t.provider, t.store, plan);
    assert.equal(t.sheet()[1]![2], "");
  } finally {
    await t.cleanup();
  }
});

test("execution columns and renamed columns are not counted as cleared", async () => {
  const t = await setup(0);
  try {
    for (let r = 1; r <= ROWS; r++) t.sheet()[r]![3] = ""; // results reset for a new run
    t.sheet()[0]![2] = "메모"; // 비고 renamed: values move to a new field name
    const plan = await t.plan();
    assert.deepEqual(plan.clears.cells, []);
    assert.equal(plan.clears.needsConfirm, false);
    await applySync(t.cfg, t.src, t.provider, t.store, plan);
    assert.equal((await t.store.readAll()).records.get("T2")?.메모, "note2");
  } finally {
    await t.cleanup();
  }
});

test("clearGuard 0 asks for any clear", async () => {
  const t = await setup(0);
  try {
    t.sheet()[1]![1] = "";
    const plan = await t.plan();
    assert.equal(plan.clears.count, 1);
    assert.equal(plan.clears.needsConfirm, true);
  } finally {
    await t.cleanup();
  }
});
