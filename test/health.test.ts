import assert from "node:assert/strict";
import { test } from "node:test";
import type { CedIndex, CedNote } from "../src/ced.ts";
import { parseContext } from "../src/context.ts";
import { diagnose, summarize, type HealthInput } from "../src/health.ts";

const note = (key: string, appearsIn: string[], updated = "2026-12-10T00:00:00.000Z", status = "confirmed"): CedNote => ({
  product: "shop",
  key,
  file: `shop/${key}.md`,
  keywords: [],
  appearsIn,
  tables: [],
  status,
  updated,
});
const ced: CedIndex = { notes: [note("balance", ["users.balance"]), note("grade", ["users.grade"], "2026-12-10T00:00:00.000Z", "suspended")], issues: [] };

const input = (ctx: unknown, more: Partial<HealthInput> = {}): HealthInput => ({
  name: "TC-1",
  fields: { ID: "TC-1", 동작: "로그인", 맥락: typeof ctx === "string" ? ctx : JSON.stringify(ctx) },
  contextColumn: "맥락",
  ced,
  fragments: new Map(),
  lastRevisionAt: "2026-12-11T00:00:00.000Z",
  ...more,
});

test("VALID: confirmed references, history after the CED change", () => {
  const h = diagnose(input({ db: ["users.balance"], ced: ["balance"] }));
  assert.equal(h.state, "VALID");
  assert.deepEqual(h.reasons, []);
});

test("DEPRECATED comes from the context status and wins over other states", () => {
  const h = diagnose(input({ ced: ["nope"], status: "deprecated", reason: "화면 폐기" }));
  assert.equal(h.state, "DEPRECATED");
  assert.match(h.reasons[0]!.detail, /화면 폐기/);
  assert.ok(h.reasons.some((r) => r.state === "BROKEN"));
  assert.equal(diagnose(input({ ced: ["balance"], status: "active" })).state, "VALID");
});

test("BROKEN: missing CED note, bad context, unknown fragment, held by the sheet", () => {
  assert.equal(diagnose(input({ ced: ["nope"] })).state, "BROKEN");
  assert.equal(diagnose(input("{not json")).state, "BROKEN");
  assert.equal(diagnose(input({ ced: ["balance"], status: "gone" })).state, "BROKEN");
  const frag = diagnose(input({ ced: ["balance"] }, { fields: { ID: "TC-1", 동작: "@login 후 @missing", 맥락: '{"ced":["balance"]}' }, fragments: new Map([["login", "로그인"]]) }));
  assert.equal(frag.state, "BROKEN");
  assert.match(frag.reasons[0]!.detail, /@missing/);
  assert.doesNotMatch(frag.reasons[0]!.detail, /@login/);
  assert.equal(diagnose(input({ ced: ["balance"] }, { sheet: { conflicts: [], held: "시트에 없는 열: X" } })).state, "BROKEN");
});

test("CONFLICTED only when the sheet was read", () => {
  assert.equal(diagnose(input({ ced: ["balance"] }, { sheet: { conflicts: ["충돌: 동작"] } })).state, "CONFLICTED");
  assert.equal(diagnose(input({ ced: ["balance"] }, { sheet: { conflicts: [] } })).state, "VALID");
});

test("STALE: a related CED note changed after the last revision; reviewedAt clears it", () => {
  const late: CedIndex = { notes: [note("balance", ["users.balance"], "2026-12-12T09:00:00.000Z")], issues: [] };
  assert.equal(diagnose(input({ ced: ["balance"] }, { ced: late })).state, "STALE");
  // reached through a db column the note lists
  assert.equal(diagnose(input({ db: ["users.balance"] }, { ced: late })).state, "STALE");
  assert.equal(diagnose(input({ ced: ["balance"], reviewedAt: "2026-12-12" }, { ced: late })).state, "VALID");
  assert.equal(diagnose(input({ ced: ["balance"], reviewedAt: "2026-12-11" }, { ced: late })).state, "STALE");
  // no history and no reviewedAt: cannot compare
  const h = diagnose(input({ ced: ["balance"] }, { ced: late, lastRevisionAt: undefined }));
  assert.equal(h.state, "UNVERIFIED");
});

test("optional evidence and absent CED/context are not problems; explicit unchecked references remain UNVERIFIED", () => {
  assert.equal(diagnose(input("")).state, "VALID");
  assert.deepEqual(diagnose(input("")).reasons, []);
  assert.equal(diagnose(input({ memo: "x" })).state, "VALID");
  assert.equal(diagnose(input({ ced: ["grade"] })).state, "UNVERIFIED");
  assert.equal(diagnose(input({ db: ["users.unknown"] })).state, "UNVERIFIED");
  // An absent optional catalog is not a Health issue.
  assert.equal(diagnose(input({ ced: ["nope"] }, { ced: { notes: [], issues: ["CED 폴더 없음"] } })).state, "VALID");
  assert.equal(diagnose(input({ ced: ["balance"] }, { contextColumn: undefined })).state, "VALID");
});

test("summarize counts in priority order", () => {
  const s = summarize([diagnose(input({ ced: ["balance"] })), diagnose(input({ ced: ["nope"] })), diagnose(input(""))]);
  assert.deepEqual(s, [["DEPRECATED", 0], ["BROKEN", 1], ["CONFLICTED", 0], ["STALE", 0], ["UNVERIFIED", 0], ["VALID", 2]]);
});

test("context validates status and reviewedAt", () => {
  assert.deepEqual(parseContext('{"status":"deprecated","reviewedAt":"2026-12-12"}').errors, []);
  assert.equal(parseContext('{"status":"old"}').errors.length, 1);
  assert.equal(parseContext('{"reviewedAt":"12/12"}').errors.length, 1);
});
