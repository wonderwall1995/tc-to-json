import assert from "node:assert/strict";
import { test } from "node:test";
import { merge3, type Side } from "../src/merge.ts";

const side = (o: Record<string, Record<string, string>>): Side => new Map(Object.entries(o));

test("unchanged on both sides does nothing", () => {
  const b = side({ T1: { 제목: "a" } });
  const r = merge3(b, b, b);
  assert.deepEqual([r.sheetUpdate, r.jsonWrite, r.conflicts], [[], [], []]);
  assert.deepEqual(r.nextBase.get("T1"), { 제목: "a" });
});

test("sheet edit flows to JSON, JSON edit flows to sheet, different fields merge", () => {
  const b = side({ T1: { 제목: "a", 단계: "s" } });
  const j = side({ T1: { 제목: "a", 단계: "s2" } });
  const s = side({ T1: { 제목: "a2", 단계: "s" } });
  const r = merge3(b, j, s);
  assert.deepEqual(r.sheetUpdate, [{ id: "T1", fields: { 제목: "a2", 단계: "s2" } }]);
  assert.deepEqual(r.jsonWrite, [{ id: "T1", fields: { 제목: "a2", 단계: "s2" } }]);
  assert.equal(r.conflicts.length, 0);
});

test("same field changed differently is a conflict and nothing is written", () => {
  const b = side({ T1: { 제목: "a", 단계: "s" } });
  const j = side({ T1: { 제목: "json", 단계: "s2" } });
  const s = side({ T1: { 제목: "sheet", 단계: "s" } });
  const r = merge3(b, j, s);
  assert.deepEqual(r.conflicts, [{ id: "T1", kind: "field", field: "제목", base: "a", json: "json", sheet: "sheet" }]);
  assert.deepEqual([r.sheetUpdate, r.jsonWrite], [[], []]);
  assert.deepEqual(r.nextBase.get("T1"), b.get("T1"));
});

test("same change on both sides is not a conflict", () => {
  const r = merge3(side({ T1: { 제목: "a" } }), side({ T1: { 제목: "z" } }), side({ T1: { 제목: "z" } }));
  assert.equal(r.conflicts.length, 0);
  assert.deepEqual(r.nextBase.get("T1"), { 제목: "z" });
});

test("missing key and empty cell are equal", () => {
  const r = merge3(side({ T1: { 제목: "a" } }), side({ T1: { 제목: "a" } }), side({ T1: { 제목: "a", 비고: "" } }));
  assert.deepEqual([r.sheetUpdate, r.jsonWrite, r.conflicts], [[], [], []]);
});

test("new rows on either side are copied to the other", () => {
  const r = merge3(new Map(), side({ J: { 제목: "j" } }), side({ S: { 제목: "s" } }));
  assert.deepEqual(r.sheetAdd, [{ id: "J", fields: { 제목: "j" } }]);
  assert.deepEqual(r.jsonWrite, [{ id: "S", fields: { 제목: "s" } }]);
});

test("deletes: unchanged side follows, edited side conflicts, sheet rows are never deleted", () => {
  const b = side({ A: { x: "1" }, B: { x: "1" }, C: { x: "1" }, D: { x: "1" } });
  const j = side({ A: { x: "1" }, B: { x: "2" } }); // C, D deleted in JSON
  const s = side({ C: { x: "1" }, D: { x: "2" } }); // A, B deleted in sheet
  const r = merge3(b, j, s);
  assert.deepEqual(r.jsonDelete, ["A"]);
  assert.deepEqual(r.sheetDeleteRequested, ["C"]);
  assert.deepEqual(
    r.conflicts.map((c) => [c.id, c.kind]),
    [
      ["B", "deleted-in-sheet-edited-in-json"],
      ["D", "deleted-in-json-edited-in-sheet"],
    ],
  );
  assert.equal(r.nextBase.has("A"), false);
  assert.equal(r.nextBase.has("C"), true);
});
