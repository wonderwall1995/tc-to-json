import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildLockout } from "../examples/lockout/setup.ts";
import { rulesTarget } from "../src/config.ts";
import { parseContext } from "../src/context.ts";
import { hashFields } from "../src/model.ts";
import { anchorDraft, anchorDrafts, approve, blockers, ProposalBlockedError, ProposalStore, reject, type ProposalContext } from "../src/proposals.ts";
import { FileProvider } from "../src/provider.ts";
import { impactOf, loadRules } from "../src/rules.ts";
import { JsonStore, parseJson } from "../src/store.ts";
import { applySync, planSync } from "../src/sync.ts";
import { createDashboard } from "../src/web/server.ts";

const SAMPLE = join(import.meta.dirname, "..", "examples", "lockout");

async function lockout() {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-prop-"));
  const cfg = await buildLockout(join(dir, "w"), { classify: true });
  const src = cfg.sources[0]!;
  const store = new JsonStore(src.dataDir);
  const ctx = async (): Promise<ProposalContext> => ({ cfg, src, rules: await loadRules(cfg.rules!) });
  const tc = async (id: string) => (await store.readAll()).records.get(id);
  return { dir, cfg, src, store, ctx, tc, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

const drafts = async () => parseJson(await readFile(join(SAMPLE, "proposals.draft.json"), "utf8")) as Array<{ tc: string; kind: string }>;

test("lockout sample end to end: hand-written proposals, approve all but the undecided one", async () => {
  const t = await lockout();
  try {
    const { proposals, errors } = await anchorDrafts(await t.ctx(), await drafts());
    assert.deepEqual(errors, []);
    assert.equal(proposals.length, 14);
    const pstore = new ProposalStore(t.src.dataDir);
    for (const p of proposals) await pstore.write(p);

    const lg01 = proposals.find((p) => p.tc === "LG-01")!;
    assert.deepEqual(lg01.base, { rev: 1, hash: hashFields((await t.tc("LG-01"))!) });
    assert.deepEqual(lg01.rules, [{ id: "LOCK-01", from: 1, to: 2 }]);
    assert.equal(lg01.changes[0]!.before, "비밀번호를 4회 틀린 뒤 올바른 비밀번호로 로그인한다");
    // An unlinked TC gets its rule from the draft, with no reviewed version yet.
    assert.deepEqual(proposals.find((p) => p.tc === "LG-09")!.rules, [{ id: "LOCK-01", from: null, to: 2 }]);
    // Default rules: only the links that moved on (LG-16: both; LG-14 named LOCK-01 itself).
    assert.deepEqual(proposals.find((p) => p.tc === "LG-16")!.rules.map((r) => r.id), ["LOCK-01", "LOCK-03"]);

    for (const p of (await pstore.list()).proposals) {
      if (p.kind === "undecided") {
        assert.match((await blockers(await t.ctx(), p)).join(), /판단 보류/);
        await assert.rejects(approve(await t.ctx(), p, "검토자"), ProposalBlockedError);
        continue;
      }
      await approve(await t.ctx(), p, "검토자", {}, "", "2026-12-13");
    }
    const after = (await pstore.list()).proposals;
    assert.deepEqual(after.filter((p) => p.status === "open").map((p) => p.tc), ["LG-13"]);

    const index = await loadRules(t.cfg.rules!);
    const records = (await t.store.readAll()).records;
    const impacts = [...records].map(([id, f]) => impactOf(id, f, "맥락", index));
    assert.deepEqual(impacts.filter((i) => i.state === "review").map((i) => i.name), ["LG-13"]);
    assert.deepEqual(impacts.filter((i) => i.state === "unlinked").map((i) => i.name).sort(), ["LG-11", "LG-12"]);
    assert.equal(records.get("LG-02")!["기대 결과"], "3회째에 계정이 잠긴다");
    assert.equal(records.get("LG-17")!["동작"], "비밀번호를 3회 연속 틀린 뒤 올바른 비밀번호로 로그인한다");
    assert.deepEqual(parseContext(records.get("LG-14")!["맥락"]!).value?.requirements, [
      { id: "LOCK-02", rev: 1, by: "sample", at: "2026-12-01" },
      { id: "LOCK-01", rev: 2, by: "검토자", at: "2026-12-13" },
    ]);
    // no-change only moves the reviewed version.
    assert.equal(records.get("LG-03")!["동작"], "비밀번호를 1회 틀린 뒤 올바른 비밀번호로 로그인한다");

    // The sheet follows through the usual sync: new TC appended, the rest updated, revisions recorded.
    const provider = new FileProvider((t.cfg.provider as { path: string }).path);
    const plan = await planSync(t.cfg, t.src, provider, t.store);
    assert.equal(plan.merge.sheetAdd.map((r) => r.id).join(), "LG-17");
    assert.equal(plan.merge.sheetUpdate.length, 12);
    const revs = await applySync(t.cfg, t.src, provider, t.store, plan);
    assert.equal(revs.length, 13);
  } finally {
    await t.cleanup();
  }
});

test("approval is refused when the TC or the rule changed after the proposal, and writes nothing", async () => {
  const t = await lockout();
  try {
    const pstore = new ProposalStore(t.src.dataDir);
    const all = await drafts();
    const make = async (tc: string) => {
      const p = await anchorDraft(await t.ctx(), all.find((d) => d.tc === tc));
      await pstore.write(p);
      return p;
    };

    // TC edited after the proposal.
    const p1 = await make("LG-01");
    const edited = { ...(await t.tc("LG-01"))!, "사전 조건": "다른 계정" };
    await t.store.write("LG-01", edited);
    await assert.rejects(approve(await t.ctx(), p1, "x"), /TC LG-01의 내용이 바뀜/);
    assert.deepEqual(await t.tc("LG-01"), edited);
    assert.equal((await pstore.read(p1.id)).status, "open");

    // Rule moved to a new version after the proposal.
    const p2 = await make("LG-02");
    const path = (t.cfg.provider as { path: string }).path;
    const sheet = parseJson(await readFile(path, "utf8")) as { sheets: Record<string, string[][]> };
    sheet.sheets["규칙"]![1]![2] = "비밀번호를 3회 연속 틀리면 계정을 1시간 잠근다.";
    await writeFile(path, JSON.stringify(sheet), "utf8");
    const rt = rulesTarget(t.cfg)!;
    const provider = new FileProvider(path);
    const rstore = new JsonStore(rt.src.dataDir);
    await applySync(rt.cfg, rt.src, provider, rstore, await planSync(rt.cfg, rt.src, provider, rstore));
    const before = await t.tc("LG-02");
    await assert.rejects(approve(await t.ctx(), p2, "x"), /규칙 LOCK-01가 r2 → r3로 바뀜/);
    assert.deepEqual(await t.tc("LG-02"), before);

    // A TC that appeared under the ID an add proposal wanted.
    const p3 = await make("LG-17");
    await t.store.write("LG-17", { ID: "LG-17", 동작: "누군가 먼저 만듦" });
    await assert.rejects(approve(await t.ctx(), p3, "x"), /그사이 생김/);
  } finally {
    await t.cleanup();
  }
});

test("only approved proposals reach JSON; After edits are recorded; decided ones stay decided", async () => {
  const t = await lockout();
  try {
    const all = await drafts();
    const ctx = await t.ctx();
    const p1 = await anchorDraft(ctx, all.find((d) => d.tc === "LG-01"));
    const p2 = await anchorDraft(ctx, all.find((d) => d.tc === "LG-04"));
    const pstore = new ProposalStore(t.src.dataDir);
    await pstore.write(p1);
    await pstore.write(p2);
    const lg04 = await t.tc("LG-04");

    await assert.rejects(approve(ctx, p1, "x", { "기대 결과": "x" }), /바꾸는 필드가 아님/);
    const done = await approve(ctx, p1, "검토자", { 동작: "비밀번호를 2회 연속 틀린 뒤 올바른 비밀번호로 로그인한다" }, "문구 다듬음", "2026-12-13");
    assert.equal((await t.tc("LG-01"))!["동작"], "비밀번호를 2회 연속 틀린 뒤 올바른 비밀번호로 로그인한다");
    assert.deepEqual(done.proposal.review, { decision: "applied", by: "검토자", at: "2026-12-13", note: "문구 다듬음", edited: [{ field: "동작", proposed: "비밀번호를 2회 틀린 뒤 올바른 비밀번호로 로그인한다" }] });

    await reject(ctx, p2, "검토자", "다시 씀");
    assert.deepEqual(await t.tc("LG-04"), lg04);
    assert.equal((await pstore.read(p2.id)).status, "rejected");
    await assert.rejects(approve(await t.ctx(), await pstore.read(p2.id), "x"), /이미 거절됨/);
    await assert.rejects(reject(ctx, await pstore.read(p1.id), "x"), /이미 적용됨/);
  } finally {
    await t.cleanup();
  }
});

test("drafts are checked against the current TC; deprecation marks the context", async () => {
  const t = await lockout();
  try {
    const ctx = await t.ctx();
    const base = { tc: "LG-01", kind: "modify", author: "claude" };
    const bad = async (d: object, re: RegExp) => assert.rejects(anchorDraft(ctx, { ...base, ...d }), re);
    await bad({ changes: [{ field: "동작", after: "x", reason: "r", before: "옛 값" }] }, /before가 지금 값과 다름/);
    await bad({ changes: [{ field: "맥락", after: "{}", reason: "r" }] }, /ID·맥락·실행 값 열/);
    await bad({ changes: [{ field: "결과", after: "Pass", reason: "r" }] }, /ID·맥락·실행 값 열/);
    await bad({ changes: [{ field: "동작", after: "x" }] }, /이유\(reason\)/);
    await bad({ changes: [] }, /changes가 필요함/);
    await bad({ author: "gpt", changes: [] }, /author/);
    await bad({ kind: "undecided" }, /undecidedReason/);
    await bad({ kind: "no-change", changes: [{ field: "동작", after: "x", reason: "r" }] }, /changes를 두지 않음/);
    await bad({ kind: "add" }, /이미 있음/);
    await bad({ tc: "NOPE" }, /없음/);
    await bad({ rules: ["NOPE"], changes: [{ field: "동작", after: "x", reason: "r" }] }, /규칙 "NOPE" 없음/);

    const p = await anchorDraft(ctx, { tc: "AD-03", kind: "deprecate", author: "human", changed: "관리자 해제 기능 제거" });
    await new ProposalStore(t.src.dataDir).write(p);
    await approve(ctx, p, "검토자", {}, "", "2026-12-13");
    const value = parseContext((await t.tc("AD-03"))!["맥락"]!).value!;
    assert.equal(value.status, "deprecated");
    assert.equal(value.reason, "관리자 해제 기능 제거");
    assert.equal(impactOf("AD-03", (await t.tc("AD-03"))!, "맥락", ctx.rules!).state, "deprecated");
  } finally {
    await t.cleanup();
  }
});

function call(port: number, method: string, path: string, token: string, body?: unknown) {
  return new Promise<{ status: number; data: any }>((resolve, reject) => {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const req = request(
      { host: "127.0.0.1", port, method, path, headers: { host: `127.0.0.1:${port}`, "x-tc2j-token": token, ...(text ? { "content-type": "application/json", "content-length": Buffer.byteLength(text) } : {}) } },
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

test("dashboard: list proposals with blockers, approve with edits, reject, refuse stale", async () => {
  const t = await lockout();
  const provider = new FileProvider((t.cfg.provider as { path: string }).path);
  const dash = createDashboard(t.cfg, async () => provider, { reviewer: "대시보드" });
  const port = await dash.listen(0);
  try {
    const { proposals } = await anchorDrafts(await t.ctx(), (await drafts()).filter((d) => ["LG-01", "LG-02", "LG-04", "LG-13"].includes(d.tc)));
    const pstore = new ProposalStore(t.src.dataDir);
    for (const p of proposals) await pstore.write(p);
    const id = (tc: string) => proposals.find((p) => p.tc === tc)!.id;

    let list = (await call(port, "GET", "/api/sources/0/proposals", dash.token)).data.proposals as Array<{ tc: string; blockers: string[] }>;
    assert.equal(list.length, 4);
    assert.match(list.find((p) => p.tc === "LG-13")!.blockers.join(), /판단 보류/);
    assert.deepEqual(list.find((p) => p.tc === "LG-01")!.blockers, []);

    const ok = await call(port, "POST", `/api/sources/0/proposals/${id("LG-01")}/approve`, dash.token, { edits: { 동작: "고친 동작" }, note: "n" });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.proposal.review.by, "대시보드");
    assert.equal((await t.tc("LG-01"))!["동작"], "고친 동작");
    assert.equal((await call(port, "POST", `/api/sources/0/proposals/${id("LG-01")}/approve`, dash.token, {})).status, 409);
    assert.equal((await call(port, "POST", `/api/sources/0/proposals/${id("LG-13")}/approve`, dash.token, {})).status, 409);
    assert.equal((await call(port, "POST", `/api/sources/0/proposals/${id("LG-04")}/reject`, dash.token, { note: "아님" })).status, 200);
    assert.equal((await call(port, "POST", "/api/sources/0/proposals/../x/approve", dash.token, {})).status, 404);

    await t.store.write("LG-02", { ...(await t.tc("LG-02"))!, 동작: "사람이 먼저 고침" });
    const stale = await call(port, "POST", `/api/sources/0/proposals/${id("LG-02")}/approve`, dash.token, {});
    assert.equal(stale.status, 409);
    assert.match(stale.data.error, /내용이 바뀜/);
    list = (await call(port, "GET", "/api/sources/0/proposals", dash.token)).data.proposals;
    assert.deepEqual(list.map((p: any) => [p.tc, p.status]).sort(), [["LG-01", "applied"], ["LG-02", "open"], ["LG-04", "rejected"], ["LG-13", "open"]]);
  } finally {
    dash.server.close();
    await t.cleanup();
  }
});
