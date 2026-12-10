import assert from "node:assert/strict";
import { test } from "node:test";
import { parseConfig, type Source } from "../src/config.ts";
import { applyInit, planInit, planSetHeader } from "../src/init.ts";
import { MemoryProvider } from "../src/provider.ts";

const cfg = parseConfig(
  { provider: { type: "file", path: "x" }, sheet: "TC", idColumn: "ID", columns: ["기능", "제목", "ID"], fragmentSheet: "조각" },
  "/",
);
const tc = cfg.sources[0] as Source;

test("columns always start with the ID column, once", () => {
  assert.deepEqual(cfg.columns, ["ID", "기능", "제목"]);
});

test("empty spreadsheet: creates both tabs with headers", async () => {
  const p = new MemoryProvider({ 시트1: [] });
  await applyInit(p, await planInit(cfg, p, [tc], true));
  assert.deepEqual(p.sheets.get("TC"), [["ID", "기능", "제목"]]);
  assert.deepEqual(p.sheets.get("조각"), [["ID", "내용"]]);
  assert.deepEqual(p.sheets.get("시트1"), []);
});

test("existing header: keeps columns and data, appends only missing columns", async () => {
  const p = new MemoryProvider({
    TC: [
      ["제목", "ID", "내 열", ""],
      ["로그인", "T1", "x"],
    ],
    조각: [["ID", "내용"]],
  });
  const plans = await planInit(cfg, p, [tc], true);
  assert.deepEqual(plans.map((x) => x.added), [["기능"], []]);
  await applyInit(p, plans);
  assert.deepEqual(p.sheets.get("TC"), [
    ["제목", "ID", "내 열", "기능"],
    ["로그인", "T1", "x"],
  ]);
  assert.equal((await planInit(cfg, p, [tc], true)).every((x) => x.added.length === 0), true);
});

test("set-header rewrites the header in order on an empty tab, clears leftovers, refuses with data", async () => {
  const p = new MemoryProvider({ TC: [["ID", "x", "y", "z", "w"]] });
  const { cells } = await planSetHeader(cfg, tc, p);
  await p.write("TC", cells, []);
  assert.deepEqual(p.sheets.get("TC"), [["ID", "기능", "제목", "", ""]]);
  const withData = new MemoryProvider({ TC: [["ID"], ["T1"]] });
  await assert.rejects(planSetHeader(cfg, tc, withData), /데이터가 있는 행 1개/);
});

test("empty header above data is refused", async () => {
  const p = new MemoryProvider({ TC: [[], ["T1", "a"]], 조각: [] });
  const plans = await planInit(cfg, p, [tc], true);
  assert.match(plans[0]?.refused ?? "", /헤더/);
  await applyInit(p, plans);
  assert.deepEqual(p.sheets.get("TC"), [[], ["T1", "a"]]);
  assert.deepEqual(p.sheets.get("조각"), [["ID", "내용"]]);
});
