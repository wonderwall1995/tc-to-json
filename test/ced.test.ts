import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkRefs, loadCed, lookupRefs, parseFrontmatter, type TcRef } from "../src/ced.ts";

function note(product: string, appearsIn: string[], status = "confirmed"): string {
  return [
    "---",
    `product: ${JSON.stringify(product)}`,
    `keywords: ["잔액"]`,
    `appearsIn: ${JSON.stringify(appearsIn)}`,
    `tables: ${JSON.stringify([...new Set(appearsIn.map((c) => c.split(".")[0]))])}`,
    `status: ${status}`,
    `updated: "2026-12-10T00:00:00.000Z"`,
    "---",
    "# 노트",
    "",
  ].join("\n");
}

async function cedFixture() {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-ced-"));
  await mkdir(join(dir, "shop"), { recursive: true });
  await mkdir(join(dir, "bank"), { recursive: true });
  await writeFile(join(dir, "shop", "shop.md"), "---\nproduct: \"shop\"\nnotes: 2\n---\n# 목차\n");
  await writeFile(join(dir, "shop", "balance.md"), "﻿" + note("shop", ["users.balance", "orders.paid_balance"]));
  await writeFile(join(dir, "shop", "grade.md"), note("shop", ["users.grade"], "suspended"));
  await writeFile(join(dir, "shop", ".ced-manifest.json"), '{"version":1,"files":[]}');
  await writeFile(join(dir, "shop", "memo.md"), "# frontmatter 없음\n");
  await writeFile(join(dir, "bank", "balance.md"), note("bank", ["accounts.balance"]));
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

const tc = (name: string, ctx: unknown): TcRef => ({ name, fields: { ID: name, 맥락: typeof ctx === "string" ? ctx : JSON.stringify(ctx) } });

test("frontmatter values are JSON when they parse, text otherwise", () => {
  assert.deepEqual(parseFrontmatter('---\nappearsIn: ["a.b"]\nstatus: confirmed\n---\n# x'), { appearsIn: ["a.b"], status: "confirmed" });
  assert.equal(parseFrontmatter("# no fences"), undefined);
  assert.equal(parseFrontmatter("---\nstatus: x\n"), undefined); // unclosed
});

test("loadCed reads notes per product and skips the index and files without frontmatter", async () => {
  const f = await cedFixture();
  try {
    const idx = await loadCed(f.dir);
    assert.deepEqual(idx.notes.map((n) => `${n.product}/${n.key}:${n.status}`), ["bank/balance:confirmed", "shop/balance:confirmed", "shop/grade:suspended"]);
    assert.deepEqual(idx.issues, ["shop/memo.md: frontmatter 없음(건너뜀)"]);
    assert.deepEqual((await loadCed(join(f.dir, "none"))).issues, [`CED 폴더 없음: ${join(f.dir, "none")}`]);
  } finally {
    await f.cleanup();
  }
});

test("checkRefs reports broken, ambiguous, inactive and uncovered references", async () => {
  const f = await cedFixture();
  try {
    const idx = await loadCed(f.dir);
    const findings = checkRefs(
      [
        tc("T1", { db: ["users.balance"], ced: ["shop/balance"] }), // clean
        tc("T2", { ced: ["nothing"] }),
        tc("T3", { ced: ["balance"] }), // in two products
        tc("T4", { ced: ["grade"], db: ["Users.Grade", "logs.at"] }),
        tc("T5", "{not json"),
        tc("T6", ""),
      ],
      "맥락",
      idx,
    );
    assert.deepEqual(
      findings.map((x) => [x.tc, x.kind, x.ref]),
      [
        ["T2", "missing-note", "nothing"],
        ["T3", "ambiguous-note", "balance"],
        ["T4", "inactive-note", "grade"],
        ["T4", "column-case", "Users.Grade"],
        ["T4", "column-not-in-ced", "logs.at"],
        ["T5", "bad-context", ""],
      ],
    );
  } finally {
    await f.cleanup();
  }
});

test("lookupRefs finds TCs directly and through notes", async () => {
  const f = await cedFixture();
  try {
    const idx = await loadCed(f.dir);
    const tcs = [
      tc("A", { db: ["users.balance"] }),
      tc("B", { ced: ["shop/balance"] }),
      tc("C", { db: ["users.grade"] }),
      tc("D", { db: ["orders.paid_balance"] }),
    ];
    const byColumn = lookupRefs(tcs, "맥락", idx, "users.balance");
    assert.deepEqual(byColumn.as, ["column"]);
    assert.deepEqual(byColumn.hits.map((h) => [h.tc, h.via]), [["A", "db"], ["B", "column-note"]]);

    const byNote = lookupRefs(tcs, "맥락", idx, "shop/balance");
    assert.deepEqual(byNote.as, ["note"]);
    assert.deepEqual(byNote.hits.map((h) => [h.tc, h.via, h.ref]), [["A", "note-column", "users.balance"], ["B", "ced", "shop/balance"], ["D", "note-column", "orders.paid_balance"]]);

    const byTable = lookupRefs(tcs, "맥락", idx, "users");
    assert.deepEqual(byTable.as, ["table"]);
    assert.deepEqual(byTable.hits.map((h) => h.tc), ["A", "C"]);
  } finally {
    await f.cleanup();
  }
});
