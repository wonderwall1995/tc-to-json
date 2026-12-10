import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseConfig, selectSources } from "../src/config.ts";
import { applyInit, planInit } from "../src/init.ts";
import { MemoryProvider } from "../src/provider.ts";
import { JsonStore } from "../src/store.ts";
import { applySync, duplicateIds, planSync } from "../src/sync.ts";

const sheets = { type: "sheets", spreadsheetId: "MAIN", keyFile: "k.json" };

test("single sheet keeps JSON directly in dataDir", () => {
  const cfg = parseConfig({ provider: { type: "file", path: "s.json" }, sheet: "TC", idColumn: "ID" }, "/base");
  assert.equal(cfg.sources.length, 1);
  assert.equal(cfg.sources[0]?.key, "");
  assert.equal(cfg.sources[0]?.dataDir, cfg.dataDir);
});

test("sources: tabs across spreadsheets, each with its own folder", () => {
  const cfg = parseConfig(
    {
      provider: sheets,
      idColumn: "ID",
      fragmentSheet: "조각",
      sources: [
        { key: "login", sheet: "로그인" },
        { key: "결제", sheet: "결제", spreadsheetId: "PAY" },
        { key: "main-pay", sheet: "결제", spreadsheetId: "MAIN" },
      ],
    },
    "/base",
  );
  assert.deepEqual(
    cfg.sources.map((s) => [s.key, s.spreadsheetId, s.sheet]),
    [
      ["login", undefined, "로그인"],
      ["결제", "PAY", "결제"],
      ["main-pay", undefined, "결제"],
    ],
  );
  assert.equal(cfg.sources[1]?.dataDir, join(cfg.dataDir, "sources", "결제"));
  assert.deepEqual(selectSources(cfg, "결제").map((s) => s.key), ["결제"]);
  assert.throws(() => selectSources(cfg, "없음"), /source "없음" 없음/);
});

test("sources config is validated", () => {
  const base = { provider: sheets, idColumn: "ID", fragmentSheet: "조각" };
  const bad = (sources: unknown, re: RegExp) => assert.throws(() => parseConfig({ ...base, sources }, "/"), re);
  bad([], /비어 있지 않은 배열/);
  bad([{ key: "a/b", sheet: "T" }], /글자·숫자/);
  bad([{ key: "A", sheet: "T" }, { key: "a", sheet: "U" }], /중복/);
  bad([{ key: "a", sheet: "T" }, { key: "b", sheet: "T", spreadsheetId: "MAIN" }], /같은 탭/);
  bad([{ key: "a", sheet: "조각" }], /조각 탭/);
  assert.throws(() => parseConfig({ ...base, sheet: "TC", sources: [{ key: "a", sheet: "T" }] }, "/"), /함께 쓸 수 없음/);
  assert.throws(
    () => parseConfig({ provider: { type: "file", path: "x" }, idColumn: "ID", sources: [{ key: "a", sheet: "T", spreadsheetId: "P" }] }, "/"),
    /"sheets"일 때만/,
  );
});

test("each source syncs into its own folder and base, unaffected by the other", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-src-"));
  try {
    const cfg = parseConfig(
      {
        provider: sheets,
        idColumn: "ID",
        columns: ["ID", "제목"],
        dataDir: dir,
        sources: [
          { key: "login", sheet: "TC" },
          { key: "pay", sheet: "TC", spreadsheetId: "PAY" },
        ],
      },
      "/",
    );
    const main = new MemoryProvider({ TC: [["ID", "제목"], ["L1", "로그인"], ["X", "공통"]] });
    const pay = new MemoryProvider({ TC: [["ID", "제목"], ["P1", "결제"], ["X", "공통"]] });
    const byKey = { login: main, pay };

    const plans = [];
    for (const src of cfg.sources) {
      const provider = byKey[src.key as keyof typeof byKey];
      const store = new JsonStore(src.dataDir);
      const plan = await planSync(cfg, src, provider, store);
      await applySync(cfg, src, provider, store, plan);
      plans.push([src.key, plan.ids] as [string, Set<string>]);
    }
    const login = new JsonStore(join(dir, "sources", "login"));
    const payStore = new JsonStore(join(dir, "sources", "pay"));
    assert.deepEqual([...(await login.readAll()).records.keys()], ["L1", "X"]);
    assert.deepEqual([...(await payStore.readAll()).records.keys()], ["P1", "X"]);
    assert.deepEqual([...duplicateIds(plans)], [["X", ["login", "pay"]]]);

    // Editing pay's JSON writes only to pay's spreadsheet.
    await payStore.write("P1", { ID: "P1", 제목: "결제 취소" });
    const paySrc = cfg.sources[1]!;
    await applySync(cfg, paySrc, pay, payStore, await planSync(cfg, paySrc, pay, payStore));
    assert.equal(pay.sheets.get("TC")![1]![1], "결제 취소");
    assert.deepEqual(main.sheets.get("TC")![1], ["L1", "로그인"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("init prepares several tabs in one spreadsheet, fragment tab only when asked", async () => {
  const cfg = parseConfig(
    { provider: sheets, idColumn: "ID", columns: ["ID", "제목"], fragmentSheet: "조각", sources: [{ key: "a", sheet: "A" }, { key: "b", sheet: "B" }] },
    "/",
  );
  const p = new MemoryProvider({ A: [["ID"]] });
  await applyInit(p, await planInit(cfg, p, cfg.sources, false));
  assert.deepEqual(p.sheets.get("A"), [["ID", "제목"]]);
  assert.deepEqual(p.sheets.get("B"), [["ID", "제목"]]);
  assert.equal(p.sheets.has("조각"), false);
});
