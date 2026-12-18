import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildLockout } from "../examples/lockout/setup.ts";
import { acceptFailures, buildPacket, parseDraftAnswers, scoreDrafts, type Accept } from "../src/drafting.ts";
import { loadRules } from "../src/rules.ts";
import { JsonStore, parseJson } from "../src/store.ts";

const SAMPLE = join(import.meta.dirname, "..", "examples", "lockout");
const read = async (name: string) => parseJson(await readFile(join(SAMPLE, name), "utf8"));

async function lockout() {
  const dir = await mkdtemp(join(tmpdir(), "tc2j-draft-"));
  const cfg = await buildLockout(join(dir, "w"), { classify: true });
  const records = (await new JsonStore(cfg.sources[0]!.dataDir).readAll()).records;
  return { cfg, records, index: await loadRules(cfg.rules!), cleanup: () => rm(dir, { recursive: true, force: true }) };
}

test("packet: TCs to review plus keyword candidates of changed rules, without context or run results", async () => {
  const t = await lockout();
  try {
    const packet = buildPacket(t.cfg, t.index, [...t.records].map(([name, fields]) => ({ name, fields })));
    const reasons = Object.fromEntries(packet.tcs.map((x) => [x.id, x.reason]));
    assert.equal(reasons["LG-01"], "review");
    assert.equal(reasons["LG-09"], "candidate");
    assert.deepEqual(packet.tcs.find((x) => x.id === "LG-09")!.candidates.map((c) => c.rule), ["LOCK-01"]);
    assert.equal(reasons["LG-15"], undefined, "deprecated TCs stay out");
    assert.equal(reasons["LG-11"], undefined, "unrelated TCs stay out by default");
    for (const tc of packet.tcs) {
      assert.equal("맥락" in tc.fields, false);
      assert.equal("결과" in tc.fields, false);
      assert.equal("ID" in tc.fields, false);
    }
    assert.deepEqual(packet.tcs.find((x) => x.id === "LG-16")!.links.map((l) => [l.rule, l.reviewed, l.current, l.state]), [["LOCK-01", 1, 2, "meaning"], ["LOCK-03", 1, 2, "meaning"]]);
    const lock01 = packet.rules.find((r) => r.id === "LOCK-01")!;
    assert.equal(lock01.current, 2);
    assert.equal(lock01.changes[0]!.kind, "의미 변경");
    assert.match(lock01.changes[0]!.before["규칙 내용"]!, /5회/);
    assert.match(lock01.changes[0]!.after["규칙 내용"]!, /3회/);
    assert.deepEqual(packet.draftFormat.lockedColumns, ["ID", "맥락", "결과"]);

    const all = buildPacket(t.cfg, t.index, [...t.records].map(([name, fields]) => ({ name, fields })), { all: true });
    assert.equal(all.tcs.length, t.records.size - 1);
  } finally {
    await t.cleanup();
  }
});

test("scoring: the sample drafts pass, and each kind of mistake is named", async () => {
  const t = await lockout();
  try {
    const answers = parseDraftAnswers(await read("answers.json"));
    const drafts = (await read("proposals.draft.json")) as Array<Record<string, unknown>>;
    const base = scoreDrafts(answers, drafts, t.records);
    assert.deepEqual(base.verdicts.filter((v) => v.verdict !== "correct"), []);
    assert.deepEqual(base.added, ["LG-17"]);
    assert.deepEqual(base.unneeded, []);

    const without = (tc: string) => drafts.filter((d) => d.tc !== tc);
    const bad = [
      ...without("LG-01").filter((d) => !["LG-02", "LG-04", "LG-07"].includes(d.tc as string)),
      { tc: "LG-01", kind: "no-change", author: "claude" },
      { tc: "LG-02", kind: "modify", author: "claude", changes: [{ field: "기대 결과", after: "5회째에 계정이 잠긴다", reason: "x" }] },
      { tc: "LG-04", kind: "undecided", author: "claude", undecidedReason: "근거 부족" },
      { tc: "LG-05", kind: "modify", author: "claude", changes: [{ field: "동작", after: "잠금 후 10분", reason: "x" }] },
      { tc: "NO-1", kind: "modify", author: "claude" },
    ];
    const s = scoreDrafts(answers, bad, t.records);
    const v = Object.fromEntries(s.verdicts.map((x) => [x.tc, x.verdict]));
    assert.equal(v["LG-01"], "missed");
    assert.equal(v["LG-02"], "wrong");
    assert.match(s.verdicts.find((x) => x.tc === "LG-02")!.why, /"5회" 남음/);
    assert.equal(v["LG-04"], "undecided");
    assert.equal(v["LG-07"], "absent");
    assert.deepEqual(s.unneeded, [{ tc: "LG-05", kind: "modify", fields: ["동작"] }]);
    assert.deepEqual(s.invalid.map((i) => i.why), ["TC NO-1 없음"]);
  } finally {
    await t.cleanup();
  }
});

test("accept alternatives and answer table format", () => {
  const accept: Accept[] = [{ "동작": { has: ["3회"] }, "기대 결과": { not: ["성공"] } }, { "동작": { has: ["2회"] } }];
  assert.deepEqual(acceptFailures({ "동작": "2회 틀린다" }, accept), []);
  assert.equal(acceptFailures({ "동작": "4회", "기대 결과": "성공" }, accept).length, 2);
  assert.throws(() => parseDraftAnswers({ impacted: [{ tc: "A", accept: [{ "동작": { has: "3회" } }] }] }), /has\?/);
  assert.throws(() => parseDraftAnswers({}), /impacted/);
});
