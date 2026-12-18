import assert from "node:assert/strict";
import { test } from "node:test";
import { SheetsProvider } from "../src/sheets.ts";

test("Google protection metadata recognizes whole sheets and warning-only protection, but not partial ranges", async () => {
  const provider = new SheetsProvider("fixture", "unused");
  let ranges: unknown[] = [{ range: { sheetId: 1 }, warningOnly: true }];
  const calls: string[] = [];
  Object.assign(provider, { call: async (url: string) => { calls.push(url); return { sheets: [{ properties: { title: "TC" }, protectedRanges: ranges }] }; } });
  assert.deepEqual(await provider.sheetProtection("TC"), { protected: true, warningOnly: true });
  ranges = [{ range: { sheetId: 1, startRowIndex: 0, startColumnIndex: 0 } }];
  assert.equal((await provider.sheetProtection("TC")).protected, true);
  ranges = [{ range: { sheetId: 1, startRowIndex: 0, endRowIndex: 10 } }];
  assert.equal((await provider.sheetProtection("TC")).protected, false);
  assert.equal((await provider.sheetProtection("new tab")).protected, false);
  ranges = [{ range: { sheetId: 1 }, warningOnly: false }];
  await assert.rejects(provider.write("TC", [{ row: 2, col: 1, value: "blocked" }], []), /보호 시트/);
  assert.ok(calls.every((url) => !url.includes("batchUpdate")));
});
