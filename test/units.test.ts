import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseConfig } from "../src/config.ts";
import { coverage } from "../src/coverage.ts";
import { checkFragments, expand, parseFragmentTable } from "../src/fragments.ts";
import { hashFields } from "../src/model.ts";
import { a1, columnLetter } from "../src/sheets.ts";
import { JsonStore } from "../src/store.ts";
import { parseTable, unknownColumns } from "../src/table.ts";

test("parseTable keys rows by ID and reports bad rows", () => {
  const t = parseTable(
    [
      ["ID", "제목", "ID2"],
      ["T1", "a"],
      ["", "no id"],
      ["T1", "dup"],
      [],
      ["T2", "b", "x"],
    ],
    "ID",
  );
  assert.deepEqual([...t.rows.keys()], ["T1", "T2"]);
  assert.deepEqual(t.rows.get("T1"), { record: { id: "T1", fields: { ID: "T1", 제목: "a", ID2: "" } }, rowNumber: 2 });
  assert.equal(t.rows.get("T2")?.rowNumber, 6);
  assert.deepEqual(t.issues, ["3행: ID 없음(동기화 제외)", '4행: 중복 ID "T1"(첫 행만 사용)']);
});

test("parseTable fails clearly without the ID column", () => {
  assert.match(parseTable([["제목"]], "ID").issues[0] ?? "", /ID 열/);
});

test("unknownColumns ignores empty values", () => {
  assert.deepEqual(unknownColumns(["ID"], { ID: "1", 새열: "v", 빈열: "" }), ["새열"]);
});

test("hash ignores key order and empty values", () => {
  assert.equal(hashFields({ a: "1", b: "2" }), hashFields({ b: "2", a: "1", c: "" }));
  assert.notEqual(hashFields({ a: "1" }), hashFields({ a: "2" }));
});

test("fragments expand one level and reject nesting", () => {
  const { fragments, issues } = parseFragmentTable([
    ["ID", "내용"],
    ["@pre:login", "1. 로그인한다"],
    ["nested", "@pre:login 후 이동"],
    ["pre:login", "dup"],
  ]);
  assert.deepEqual(issues, ['조각 4행: 중복 id "pre:login"']);
  assert.deepEqual(checkFragments(fragments), ['조각 "nested"가 다른 조각 "@pre:login"를 참조함(1단계만 허용)']);
  assert.deepEqual(expand("@pre:login\n2. 결제 @없음", fragments), { text: "1. 로그인한다\n2. 결제 @없음", unknown: ["없음"] });
  assert.deepEqual(expand("문의 qa@pre:login", fragments).unknown, []);
  assert.equal(expand("문의 qa@pre:login", fragments).text, "문의 qa@pre:login");
});

test("coverage finds empty intersections and rows without axis values", () => {
  const records = new Map([
    ["T1", { 기능: "결제, 환불", 환경: "DEV" }],
    ["T2", { 기능: "결제", 환경: "LIVE" }],
    ["T3", { 기능: "환불", 환경: "" }],
  ]);
  const c = coverage(records, "기능", "환경");
  assert.deepEqual(c.counts["결제"], { DEV: ["T1"], LIVE: ["T2"] });
  assert.deepEqual(c.gaps, [["환불", "LIVE"]]);
  assert.deepEqual(c.missingAxis, ["T3"]);
  assert.deepEqual(coverage(records, "기능", "환경", undefined, ["DEV", "LIVE", "STG"]).gaps.length, 3);
});

test("sheet addressing", () => {
  assert.deepEqual([0, 25, 26, 51, 701, 702].map(columnLetter), ["A", "Z", "AA", "AZ", "ZZ", "AAA"]);
  assert.equal(a1("Q'A", "B3"), "'Q''A'!B3");
});

test("config resolves paths and validates", () => {
  const cfg = parseConfig({ provider: { type: "file", path: "s.json" }, sheet: "TC", idColumn: "ID" }, "/base");
  assert.equal(cfg.headerRow, 1);
  assert.deepEqual(cfg.axes, []);
  assert.match(cfg.dataDir, /data$/);
  assert.throws(() => parseConfig({ provider: { type: "x" }, sheet: "TC", idColumn: "ID" }, "/"), /provider.type/);
  assert.throws(() => parseConfig({ provider: { type: "sheets" }, sheet: "TC", idColumn: "ID" }, "/"), /spreadsheetId/);
  const bad = { provider: { type: "sheets", spreadsheetId: "x", credentialsEnv: "C:\tkey.json" }, sheet: "TC", idColumn: "ID" };
  assert.throws(() => parseConfig(bad, "/"), /keyFile/);
  const ok = parseConfig({ provider: { type: "sheets", spreadsheetId: "x", keyFile: "C:/k.json" }, sheet: "TC", idColumn: "ID" }, "/");
  assert.equal(ok.provider.type === "sheets" && ok.provider.keyFile?.endsWith("k.json"), true);
});

test("JsonStore round-trips, encodes unsafe ids and reports bad files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-"));
  try {
    const store = new JsonStore(dir);
    await store.write("TC-1", { 제목: "a" });
    await store.write("로그인/1", { 제목: "b" });
    assert.equal(JsonStore.fileName("로그인/1").startsWith("~"), true);
    assert.equal(JsonStore.fileName("..").startsWith("~"), true);
    await writeFile(join(store.tcsDir, "broken.json"), "{", "utf8");
    await writeFile(join(store.tcsDir, "wrong.json"), JSON.stringify({ id: "other", fields: {} }), "utf8");
    const { records, issues } = await store.readAll();
    assert.deepEqual(Object.fromEntries(records), { "TC-1": { 제목: "a" }, "로그인/1": { 제목: "b" } });
    assert.equal(issues.length, 2);
    await store.delete("TC-1");
    assert.equal((await store.readAll()).records.has("TC-1"), false);
    assert.equal((await store.readBase()).size, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
