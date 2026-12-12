import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { isDeprecated } from "../src/context.ts";
import { coverage, readNotApplicable, setNotApplicable, type NotApplicable } from "../src/coverage.ts";

const records = new Map([
  ["T1", { 기능: "결제", 환경: "DEV" }],
  ["T2", { 기능: "결제", 환경: "LIVE" }],
  ["T3", { 기능: "환불", 환경: "DEV" }],
  ["T4", { 기능: "환불", 환경: "LIVE" }],
  ["T5", { 기능: "조회", 환경: "DEV" }],
]);

test("cells are covered, gap or not-applicable; DEPRECATED TCs are not counted", () => {
  const na: NotApplicable[] = [{ axes: ["환경", "기능"], cell: ["LIVE", "조회"], reason: "운영에서는 조회 화면 없음" }];
  const c = coverage(records, "기능", "환경", undefined, undefined, { deprecated: new Set(["T4"]), notApplicable: na });
  const kind = (a: string, b: string) => c.cells.find((x) => x.a === a && x.b === b)!;
  assert.equal(kind("결제", "DEV").kind, "covered");
  // only a DEPRECATED TC there: a missing candidate, the old TC shown apart
  assert.equal(kind("환불", "LIVE").kind, "gap");
  assert.deepEqual(kind("환불", "LIVE").deprecated, ["T4"]);
  assert.deepEqual(kind("환불", "LIVE").tcs, []);
  // declared with the axes written the other way round
  assert.equal(kind("조회", "LIVE").kind, "not-applicable");
  assert.equal(kind("조회", "LIVE").notApplicable?.reason, "운영에서는 조회 화면 없음");
  assert.deepEqual(c.gaps, [["환불", "LIVE"]]);
  assert.deepEqual(c.deprecated, ["T4"]);
});

test("a declaration on a covered cell stays visible; one naming an unused value is reported", () => {
  const na: NotApplicable[] = [
    { axes: ["기능", "환경"], cell: ["결제", "DEV"], reason: "" },
    { axes: ["기능", "환경"], cell: ["정산", "DEV"], reason: "" },
    { axes: ["기능", "플랫폼"], cell: ["결제", "iOS"], reason: "" },
  ];
  const c = coverage(records, "기능", "환경", undefined, undefined, { notApplicable: na });
  const cell = c.cells.find((x) => x.a === "결제" && x.b === "DEV")!;
  assert.equal(cell.kind, "covered");
  assert.ok(cell.notApplicable);
  assert.deepEqual(c.unusedDeclarations.map((n) => n.cell[0]), ["정산"]);
});

test("coverage.json: missing file is empty, set replaces either-way duplicates, remove withdraws, bad file fails", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-cov-"));
  try {
    assert.deepEqual(await readNotApplicable(dir), []);
    await setNotApplicable(dir, { axes: ["기능", "환경"], cell: ["조회", "LIVE"], reason: "a" }, true);
    let list = await setNotApplicable(dir, { axes: ["환경", "기능"], cell: ["LIVE", "조회"], reason: "b" }, true);
    assert.equal(list.length, 1);
    assert.equal(list[0]!.reason, "b");
    const file = JSON.parse(await readFile(join(dir, "coverage.json"), "utf8"));
    assert.equal(file.schemaVersion, 1);
    list = await setNotApplicable(dir, { axes: ["기능", "환경"], cell: ["조회", "LIVE"], reason: "" }, false);
    assert.deepEqual(list, []);
    await writeFile(join(dir, "coverage.json"), '{"notApplicable": []}');
    await assert.rejects(readNotApplicable(dir), /schemaVersion/);
    await writeFile(join(dir, "coverage.json"), '{"schemaVersion":1,"notApplicable":[{"axes":["기능","기능"],"cell":["a","b"]}]}');
    await assert.rejects(readNotApplicable(dir), /두 축이 같음/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("isDeprecated reads the context status", () => {
  assert.equal(isDeprecated('{"status":"deprecated"}'), true);
  assert.equal(isDeprecated('{"status":"active"}'), false);
  assert.equal(isDeprecated("not json"), false);
});
