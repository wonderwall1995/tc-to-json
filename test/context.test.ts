import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseConfig } from "../src/config.ts";
import { parseContext } from "../src/context.ts";
import { planRename } from "../src/init.ts";
import { MemoryProvider } from "../src/provider.ts";
import { JsonStore } from "../src/store.ts";
import { applySync, planSync } from "../src/sync.ts";

test("parseContext accepts an object with db/ced lists and free keys", () => {
  assert.deepEqual(parseContext(""), { errors: [] });
  const ok = parseContext('{"db":["users.balance"],"ced":["balance"],"memo":"x"}');
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.value?.db, ["users.balance"]);
});

test("parseContext reports bad JSON, non-objects and malformed db refs", () => {
  assert.match(parseContext("{db:").errors[0] ?? "", /JSON이 아님/);
  assert.deepEqual(parseContext("[1]").errors, ["JSON 객체 {…}여야 함"]);
  assert.deepEqual(parseContext('{"db":"users.balance"}').errors, ['"db"는 문자열 배열이어야 함']);
  assert.deepEqual(parseContext('{"db":["balance"]}').errors, ['"db" 값 "balance"는 테이블.컬럼 형식이어야 함']);
});

const raw = {
  provider: { type: "file", path: "x" },
  sheet: "TC",
  idColumn: "ID",
  columns: ["ID", "동작", "맥락"],
  contextColumn: "맥락",
};

test("sync reports bad context cells but still syncs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-ctx-"));
  try {
    const cfg = parseConfig({ ...raw, dataDir: dir }, "/");
    const p = new MemoryProvider({
      TC: [
        ["ID", "동작", "맥락"],
        ["T1", "a", '{"db":["users.balance"]}'],
        ["T2", "b", "잔액"],
      ],
    });
    const store = new JsonStore(dir);
    const plan = await planSync(cfg, cfg.sources[0]!, p, store);
    assert.equal(plan.issues.filter((i) => i.startsWith("맥락")).length, 1);
    assert.match(plan.issues.join("\n"), /맥락 T2\(시트\): JSON이 아님/);
    await applySync(cfg, cfg.sources[0]!, p, store, plan);
    assert.equal((await store.readAll()).records.size, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("renaming a header moves JSON keys on the next sync", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-ren-"));
  try {
    const cfg = parseConfig({ ...raw, dataDir: dir }, "/");
    const p = new MemoryProvider({ TC: [["ID", "동작", "DB 컬럼"], ["T1", "a", "users.balance"]] });
    const store = new JsonStore(dir);
    await applySync(cfg, cfg.sources[0]!, p, store, await planSync(cfg, cfg.sources[0]!, p, store));

    const cell = await planRename(cfg, cfg.sources[0]!, p, "DB 컬럼", "맥락");
    assert.deepEqual(cell, { row: 1, col: 2, value: "맥락" });
    await p.write("TC", [cell], []);
    await applySync(cfg, cfg.sources[0]!, p, store, await planSync(cfg, cfg.sources[0]!, p, store));
    assert.deepEqual((await store.readAll()).records.get("T1"), { ID: "T1", 동작: "a", 맥락: "users.balance" });

    await assert.rejects(planRename(cfg, cfg.sources[0]!, p, "없는열", "x"), /없음/);
    await assert.rejects(planRename(cfg, cfg.sources[0]!, p, "동작", "맥락"), /이미 있음/);
    await assert.rejects(planRename(cfg, cfg.sources[0]!, p, "ID", "번호"), /ID 열/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
