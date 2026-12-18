import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { buildLockout } from "../examples/lockout/setup.ts";
import { parseConfig, rulesTarget, type Config } from "../src/config.ts";
import { parseContext } from "../src/context.ts";
import { diagnose } from "../src/health.ts";
import { FileProvider } from "../src/provider.ts";
import { candidatesFor, classify, evaluate, impactOf, linkTc, loadRules, parseAnswers, reviewTc, terms, unlinkTc, withRequirement, type RuleIndex } from "../src/rules.ts";
import { JsonStore, parseJson } from "../src/store.ts";
import { createDashboard } from "../src/web/server.ts";

const base = { provider: { type: "file", path: "x" }, sheet: "TC", idColumn: "ID", contextColumn: "맥락" };

test("config rules: defaults, own data folder, and refusals", () => {
  const cfg = parseConfig({ ...base, rules: { sheet: "규칙" } }, "/w");
  assert.equal(cfg.rules?.idColumn, "규칙 ID");
  assert.deepEqual(cfg.rules?.columns, ["규칙 ID", "기능", "규칙 내용", "출처", "상태"]);
  assert.deepEqual(cfg.rules?.contentColumns, ["규칙 내용"]);
  assert.equal(cfg.rules?.dataDir, resolve("/w", "data", "rules"));
  const custom = parseConfig({ ...base, rules: { sheet: "R", idColumn: "RID", columns: ["본문"], contentColumns: ["본문"] } }, "/w");
  assert.deepEqual(custom.rules?.columns, ["RID", "본문"]);
  const t = rulesTarget(custom)!;
  assert.equal(t.cfg.idColumn, "RID");
  assert.equal(t.cfg.contextColumn, undefined);
  assert.deepEqual(t.cfg.executionColumns, []);
  assert.throws(() => parseConfig({ ...base, rules: { sheet: "TC" } }, "/w"), /TC 탭과 같음/);
  assert.throws(() => parseConfig({ ...base, rules: { sheet: "R", contentColumns: ["없는열"] } }, "/w"), /rules\.columns에 없음/);
  assert.throws(() => parseConfig({ ...base, rules: { sheet: "R", contentColumns: ["규칙 ID"] } }, "/w"), /ID 열/);
  assert.equal(parseConfig(base, "/w").rules, undefined);
});

test("context requirements: format errors, and editing keeps other keys", () => {
  assert.deepEqual(parseContext('{"requirements":[{"id":"A","rev":1,"by":"x","at":"2026-12-01"}]}').errors, []);
  const bad = parseContext('{"requirements":[{"id":"A","rev":0},{"id":"A","rev":1,"at":"12/1"},"B"]}').errors;
  assert.deepEqual(bad, [
    '"requirements"[0].rev는 검토한 규칙 버전(1 이상 정수)이어야 함',
    '"requirements"[1]: 규칙 "A"가 두 번 있음',
    '"requirements"[1].at은 YYYY-MM-DD 날짜여야 함',
    '"requirements"[2]는 {"id", "rev", "by", "at"} 객체여야 함',
  ]);
  assert.deepEqual(parseContext('{"requirements":"A"}').errors, ['"requirements"는 [{"id", "rev"}, …] 배열이어야 함']);

  const cell = withRequirement('{"db":["users.x"]}', "A", { id: "A", rev: 2 });
  assert.deepEqual(JSON.parse(cell), { db: ["users.x"], requirements: [{ id: "A", rev: 2 }] });
  assert.deepEqual(JSON.parse(withRequirement(cell, "A", { id: "A", rev: 3 })).requirements, [{ id: "A", rev: 3 }]);
  assert.deepEqual(JSON.parse(withRequirement(cell, "A", undefined)), { db: ["users.x"] });
  assert.equal(withRequirement('{"requirements":[{"id":"A","rev":1}]}', "A", undefined), "");
  assert.throws(() => withRequirement("{깨짐", "A", undefined), /맥락 오류/);
});

test("terms: Hangul bigrams, numbers with their unit, Latin words", () => {
  assert.deepEqual([...terms("비밀번호를 5회 Lock")].sort(), ["5회", "lock", "밀번", "번호", "비밀", "호를"].sort());
});

async function lockout(classified: boolean) {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-rules-"));
  const cfg = await buildLockout(join(dir, "w"), { classify: classified });
  const index = await loadRules(cfg.rules!);
  const records = [...(await new JsonStore(cfg.sources[0]!.dataDir).readAll()).records].map(([name, fields]) => ({ name, fields }));
  const impacts = () => records.map((r) => impactOf(r.name, r.fields, cfg.contextColumn!, index));
  return { dir, cfg, index, records, impacts, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

const byState = (impacts: Array<{ name: string; state: string }>, state: string) => impacts.filter((i) => i.state === state).map((i) => i.name).sort();

test("lockout sample: rule versions, content changes, and nothing decided before classification", async () => {
  const t = await lockout(false);
  try {
    const rev = (id: string) => t.index.rules.get(id)!.rev;
    assert.deepEqual(["LOCK-01", "LOCK-02", "LOCK-03", "LOCK-04", "LOCK-05"].map(rev), [2, 2, 2, 1, 2]);
    // LOCK-05 changed only its source column: a new version, but no content change to classify.
    assert.deepEqual(t.index.rules.get("LOCK-05")!.changes, []);
    assert.deepEqual(t.index.rules.get("LOCK-01")!.changes.map((c) => [c.rev, c.type, c.kind]), [[2, "content", undefined]]);
    const imp = t.impacts();
    assert.deepEqual(byState(imp, "review"), []);
    assert.equal(byState(imp, "pending").length, 11);
    assert.deepEqual(byState(imp, "unlinked"), ["LG-09", "LG-10", "LG-11", "LG-12"]);
    assert.deepEqual(byState(imp, "deprecated"), ["LG-15"]);
    assert.deepEqual(byState(imp, "ok"), ["AD-01", "AD-02", "AD-03", "PW-01", "PW-02"]);
  } finally {
    await t.cleanup();
  }
});

test("lockout sample: impact after classification and the baseline against the answer table", async () => {
  const t = await lockout(true);
  try {
    const imp = t.impacts();
    assert.deepEqual(byState(imp, "review"), ["LG-01", "LG-02", "LG-03", "LG-04", "LG-07", "LG-08", "LG-13", "LG-16"]);
    assert.deepEqual(byState(imp, "pending"), []);
    // LOCK-02 was wording only: its TCs stay up to date.
    assert.deepEqual(imp.find((i) => i.name === "LG-05")!.links.map((l) => l.state), ["wording"]);

    const { candidates } = candidatesFor(t.cfg, t.cfg.contextColumn!, t.index, t.records);
    assert.ok(candidates.some((c) => c.tc === "LG-09" && c.rule === "LOCK-01"));
    assert.ok(candidates.some((c) => c.tc === "LG-10" && c.rule === "LOCK-03"));
    assert.ok(!candidates.some((c) => c.tc === "LG-15"), "DEPRECATED TCs get no candidates");

    const answers = parseAnswers(parseJson(await readFile(join(import.meta.dirname, "..", "examples", "lockout", "answers.json"), "utf8")));
    const e = evaluate(imp, answers, candidates);
    assert.equal(e.truth, 10);
    assert.deepEqual(e.found.sort(), ["LG-01", "LG-02", "LG-04", "LG-07", "LG-16"]);
    assert.deepEqual(e.missed.map((m) => m.tc).sort(), ["AD-02", "LG-09", "LG-10", "LG-14", "PW-02"]);
    assert.deepEqual(e.falseAlarms.map((f) => f.tc).sort(), ["LG-03", "LG-08", "LG-13"]);
    assert.match(e.falseAlarms.find((f) => f.tc === "LG-13")!.why, /잘못 연결/);
    assert.deepEqual(e.wrongLinks, [{ tc: "LG-13", rule: "LOCK-01" }]);
    assert.deepEqual(e.candidateRecall.suggested.sort(), ["LG-09", "LG-10", "LG-14"]);
  } finally {
    await t.cleanup();
  }
});

function health(fields: Record<string, string>, rules?: RuleIndex) {
  return diagnose({ name: "T", fields, contextColumn: "맥락", rules });
}

test("review, link and Health: rule-based STALE clears only by moving the reviewed version", async () => {
  const t = await lockout(true);
  try {
    const lg03 = t.records.find((r) => r.name === "LG-03")!.fields;
    const before = health(lg03, t.index);
    assert.equal(before.state, "STALE");
    assert.match(before.reasons[0]!.detail, /LOCK-01 r1→r2: r2 의미 변경/);
    // Editing an unrelated field does not clear it (the old CED-based weakness).
    assert.equal(health({ ...lg03, 비고: "아무 수정" }, t.index).state, "STALE");

    const r = reviewTc(lg03, "맥락", t.index, "검토자", "2026-12-13");
    assert.deepEqual(r.updated, [{ rule: "LOCK-01", from: 1, to: 2 }]);
    assert.deepEqual(parseContext(r.fields["맥락"]!).value?.requirements, [{ id: "LOCK-01", rev: 2, by: "검토자", at: "2026-12-13" }]);
    assert.equal(health(r.fields, t.index).state, "VALID");
    assert.deepEqual(reviewTc(r.fields, "맥락", t.index, "x").updated, []);
    assert.throws(() => reviewTc(lg03, "맥락", t.index, "x", undefined, "LOCK-04"), /연결돼 있지 않음/);

    const lg09 = t.records.find((x) => x.name === "LG-09")!.fields;
    assert.equal(health(lg09, t.index).state, "VALID"); // no rule link is optional, not a Health problem
    assert.equal(impactOf("LG-09", lg09, "맥락", t.index).state, "unlinked");
    const linked = linkTc(lg09, "맥락", t.index, "LOCK-01", "검토자", "2026-12-13");
    assert.equal(impactOf("LG-09", linked, "맥락", t.index).state, "ok");
    assert.equal(impactOf("LG-09", unlinkTc(linked, "맥락", "LOCK-01"), "맥락", t.index).state, "unlinked");
    assert.throws(() => linkTc(lg09, "맥락", t.index, "NOPE", "x"), /없음/);

    const broken = { ID: "T", 맥락: '{"requirements":[{"id":"NOPE","rev":1},{"id":"LOCK-04","rev":9}]}' };
    assert.equal(impactOf("T", broken, "맥락", t.index).state, "broken");
    assert.equal(health(broken, t.index).state, "BROKEN");
    // Requirements without a rule tab configured: cannot be checked.
    assert.match(health(lg03).reasons.map((x) => x.detail).join("\n"), /설정 rules/);
  } finally {
    await t.cleanup();
  }
});

test("classification: only content changes, replaced on a second call, ignored when content differs", async () => {
  const t = await lockout(false);
  try {
    const rules = t.cfg.rules!;
    await assert.rejects(classify(rules, t.index, "LOCK-05", 2, "meaning", "x"), /내용 변경이 아님/);
    await assert.rejects(classify(rules, t.index, "NOPE", 2, "meaning", "x"), /없음/);
    await classify(rules, t.index, "LOCK-01", 2, "wording", "x");
    await classify(rules, t.index, "LOCK-01", 2, "meaning", "y");
    const file = parseJson(await readFile(join(rules.dataDir, "classifications.json"), "utf8")) as { changes: Array<{ kind: string; by: string }> };
    assert.deepEqual(file.changes.map((c) => [c.kind, c.by]), [["meaning", "y"]]);
    assert.equal((await loadRules(rules)).rules.get("LOCK-01")!.changes[0]!.kind, "meaning");
  } finally {
    await t.cleanup();
  }
});

function call(port: number, method: string, path: string, token: string, body?: unknown) {
  return new Promise<{ status: number; data: any }>((resolve, reject) => {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const req = request(
      {
        host: "127.0.0.1",
        port,
        method,
        path,
        headers: { host: `127.0.0.1:${port}`, "x-tc2j-token": token, ...(text ? { "content-type": "application/json", "content-length": Buffer.byteLength(text) } : {}) },
      },
      (res) => {
        let out = "";
        res.setEncoding("utf8");
        res.on("data", (c: string) => (out += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, data: out ? JSON.parse(out) : undefined }));
      },
    );
    req.on("error", reject);
    req.end(text);
  });
}

test("dashboard: impact, classify, review, link, and rule tab preview/apply", async () => {
  const t = await lockout(false);
  const cfg: Config = t.cfg;
  const provider = new FileProvider((cfg.provider as { path: string }).path);
  const dash = createDashboard(cfg, async () => provider, { reviewer: "대시보드" });
  const port = await dash.listen(0);
  const tok = dash.token;
  try {
    assert.equal((await call(port, "GET", "/api/state", tok)).data.rules.sheet, "규칙");
    let d = (await call(port, "GET", "/api/sources/0/impact", tok)).data;
    assert.equal(d.pending.length, 3);
    assert.equal(d.impacts.filter((i: { state: string }) => i.state === "pending").length, 11);

    assert.equal((await call(port, "POST", "/api/rules/classify", tok, { rule: "LOCK-01", rev: 2, kind: "maybe" })).status, 400);
    assert.equal((await call(port, "POST", "/api/rules/classify", tok, { rule: "LOCK-05", rev: 2, kind: "meaning" })).status, 400);
    for (const [rule, kind] of [["LOCK-01", "meaning"], ["LOCK-02", "wording"], ["LOCK-03", "meaning"]]) {
      const r = await call(port, "POST", "/api/rules/classify", tok, { rule, rev: 2, kind });
      assert.equal(r.status, 200);
      assert.equal(r.data.by, "대시보드");
    }
    d = (await call(port, "GET", "/api/sources/0/impact", tok)).data;
    assert.equal(d.impacts.filter((i: { state: string }) => i.state === "review").length, 8);

    const rv = await call(port, "POST", "/api/sources/0/tcs/LG-03/review", tok, {});
    assert.deepEqual(rv.data.updated, [{ rule: "LOCK-01", from: 1, to: 2 }]);
    assert.equal((await call(port, "POST", "/api/sources/0/tcs/LG-09/link", tok, { rule: "LOCK-01", on: true })).status, 200);
    assert.equal((await call(port, "POST", "/api/sources/0/tcs/LG-09/link", tok, { rule: "NOPE", on: true })).status, 400);
    const tcs = (await call(port, "GET", "/api/sources/0/tcs", tok)).data.tcs as Array<{ id: string; health: { state: string } }>;
    assert.equal(tcs.find((x) => x.id === "LG-03")!.health.state, "VALID");
    assert.equal(tcs.find((x) => x.id === "LG-01")!.health.state, "STALE");
    d = (await call(port, "GET", "/api/sources/0/impact", tok)).data;
    assert.equal(d.impacts.find((i: { name: string }) => i.name === "LG-09").state, "ok");

    // Rule tab: change a rule in the sheet, preview, apply → new version waiting for classification.
    const sheet = parseJson(await readFile(provider.path, "utf8")) as { sheets: Record<string, string[][]> };
    sheet.sheets["규칙"]![4]![2] = "비밀번호 재설정을 완료하면 잠금이 즉시 해제된다.";
    await (await import("node:fs/promises")).writeFile(provider.path, JSON.stringify(sheet), "utf8");
    const p = (await call(port, "POST", "/api/rules/preview", tok)).data;
    assert.equal(p.counts.jsonWrite, 1);
    assert.equal((await call(port, "POST", "/api/rules/apply", tok, { planId: "stale" })).status, 409);
    const a = await call(port, "POST", "/api/rules/apply", tok, { planId: p.planId });
    assert.equal(a.data.applied, true);
    assert.equal(a.data.pending, 1);
    d = (await call(port, "GET", "/api/sources/0/impact", tok)).data;
    assert.deepEqual(d.pending.map((c: { rule: string; rev: number }) => [c.rule, c.rev]), [["LOCK-04", 2]]);
  } finally {
    dash.server.close();
    await t.cleanup();
  }
});
