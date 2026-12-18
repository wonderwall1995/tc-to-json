import { executionColumnsOf, type Config } from "./config.ts";
import { isDeprecated, parseContext, requirementsOf } from "./context.ts";
import { fieldValue, type Fields } from "./model.ts";
import { PROPOSAL_KINDS, type Draft, type ProposalKind } from "./proposals.ts";
import { candidatesFor, changeMeaning, CHANGE_LABEL, impactOf, linkStatus, type ImpactState, type RuleIndex } from "./rules.ts";

/**
 * Drafting without calling a model (REQ-0015): the tool hands out a work packet with what a
 * draft author needs (the TCs to look at, the rule changes, the draft format) and scores the
 * drafts that come back against a hand-made answer table. Whoever writes the drafts — a person,
 * or Claude/Codex in a conversation — the packet is the only TC data that has to leave the tool.
 */

export const PACKET_SCHEMA = 1;

/** Fields a draft may change; ID, context (tool-managed) and run results are left out. */
function definitionFields(cfg: Config, fields: Fields): Fields {
  const skip = new Set([cfg.idColumn, ...(cfg.contextColumn ? [cfg.contextColumn] : []), ...executionColumnsOf(cfg)]);
  const out: Fields = {};
  for (const [k, v] of Object.entries(fields)) if (!skip.has(k) && v !== "") out[k] = v;
  return out;
}

export interface PacketTc {
  id: string;
  /** Why the TC is in the packet: its impact state, or "candidate" (keyword match with a changed rule). */
  reason: ImpactState | "candidate";
  fields: Fields;
  links: Array<{ rule: string; reviewed: number; current: number; state: string }>;
  candidates: Array<{ rule: string; score: number }>;
}

export interface PacketRule {
  id: string;
  current: number;
  deleted: boolean;
  content: Fields;
  changes: Array<{ rev: number; type: "content" | "deleted"; kind: string; before: Fields; after: Fields }>;
}

export interface Packet {
  schemaVersion: 1;
  purpose: string;
  instructions: string[];
  draftFormat: { kinds: readonly ProposalKind[]; lockedColumns: string[]; columns: string[]; example: Draft[] };
  rules: PacketRule[];
  tcs: PacketTc[];
}

/**
 * Packet for one Suite. Default: TCs to review or waiting for classification, plus TCs with a
 * keyword candidate for a rule that changed (they may be missing a link). all: every live TC.
 * Rules: those that changed (with every change), plus those the included TCs link to.
 */
export function buildPacket(cfg: Config, index: RuleIndex, records: Array<{ name: string; fields: Fields }>, opts: { all?: boolean; min?: number } = {}): Packet {
  const contextColumn = cfg.contextColumn;
  if (!contextColumn) throw new Error("설정 contextColumn이 없어 맥락 requirements를 읽을 수 없음");
  const changed = new Set([...index.rules.values()].filter((r) => r.changes.some((c) => changeMeaning(c) !== "wording")).map((r) => r.id));
  const { candidates } = candidatesFor(cfg, contextColumn, index, records, opts.min);
  const tcs: PacketTc[] = [];
  for (const r of records) {
    const cell = fieldValue(r.fields, contextColumn);
    if (isDeprecated(cell)) continue;
    const imp = impactOf(r.name, r.fields, contextColumn, index);
    const cands = candidates.filter((c) => c.tc === r.name && changed.has(c.rule)).map((c) => ({ rule: c.rule, score: c.score }));
    const wanted = opts.all || imp.state === "review" || imp.state === "pending" || imp.state === "broken" || cands.length > 0;
    if (!wanted) continue;
    const reason = imp.state === "review" || imp.state === "pending" || imp.state === "broken" || cands.length === 0 ? imp.state : "candidate";
    const links = requirementsOf(parseContext(cell).value).map((q) => linkStatus(index, q)).map((l) => ({ rule: l.rule, reviewed: l.reviewed, current: l.current, state: l.state }));
    tcs.push({ id: r.name, reason, fields: definitionFields(cfg, r.fields), links, candidates: cands });
  }
  const ruleIds = new Set([...changed, ...tcs.flatMap((t) => [...t.links.map((l) => l.rule), ...t.candidates.map((c) => c.rule)])]);
  const content = (f: Fields) => Object.fromEntries(index.contentColumns.filter((c) => fieldValue(f, c) !== "").map((c) => [c, f[c]!]));
  const rules: PacketRule[] = [...ruleIds]
    .sort()
    .flatMap((id) => {
      const r = index.rules.get(id);
      if (!r) return [];
      return [{
        id,
        current: r.rev,
        deleted: r.deleted,
        content: content(r.fields),
        changes: r.changes.map((c) => ({ rev: c.rev, type: c.type, kind: c.type === "deleted" ? "삭제" : c.kind ? CHANGE_LABEL[c.kind] : "분류 필요", before: c.before, after: c.after })),
      }];
    });
  const locked = [cfg.idColumn, ...(cfg.contextColumn ? [cfg.contextColumn] : []), ...executionColumnsOf(cfg)];
  return {
    schemaVersion: PACKET_SCHEMA,
    purpose: "규칙(승인된 근거)이 바뀐 뒤 TC를 다시 유효하게 만드는 수정안 초안 작성. 초안은 propose로 고정한 뒤 사람이 검토·승인한다.",
    instructions: [
      "근거는 rules의 현재 내용과 변경(before→after)뿐이다. 제품의 실제 동작이나 추측으로 기대 결과를 정하지 않는다.",
      "TC 하나에 초안 하나. kind: modify(필드 수정)·add(새 TC)·deprecate(폐기)·no-change(지금 그대로 맞음)·undecided(판단 보류).",
      "의미 변경 규칙에 연결된 TC라도 바꿀 필요가 없으면 no-change. 표현만 바뀐 규칙은 TC를 바꿀 이유가 아니다.",
      "근거가 없거나 모순되면 고치지 말고 undecided와 undecidedReason을 쓴다.",
      "changes의 field는 바꿀 열 이름, after는 새 값 전체, reason은 그 필드를 바꾸는 이유(필수). lockedColumns는 바꾸지 않는다.",
      "kept(유지한 검증 의도)와 changed(바뀐 의도)를 짧게 쓴다. 폐기는 changed에 이유.",
      "rules를 생략하면 TC의 연결 중 뒤처진 규칙이 기준이 된다. 연결 없는 TC(reason candidate 등)는 근거 규칙 ID를 rules에 적는다.",
      "출력은 초안 배열 JSON 하나. author는 실제 작성 주체(human·claude·codex).",
    ],
    draftFormat: {
      kinds: PROPOSAL_KINDS,
      lockedColumns: locked,
      columns: cfg.columns.filter((c) => !locked.includes(c)),
      example: [
        { tc: "<TC ID>", kind: "modify", author: "claude", rules: ["<규칙 ID>"], changes: [{ field: "<열>", after: "<새 값>", reason: "<이유>" }], kept: "<유지한 의도>", changed: "<바뀐 의도>" },
        { tc: "<TC ID>", kind: "undecided", author: "claude", undecidedReason: "<사람이 판단할 점>" },
      ],
    },
    rules,
    tcs,
  };
}

// ---------- scoring drafts against the answer table ----------

/** Conditions on one field of the TC after the draft: every `has` text present, no `not` text. */
export interface FieldCheck {
  has?: string[];
  not?: string[];
}

/** One acceptable outcome: field -> check. A TC passes if any alternative holds. */
export type Accept = Record<string, FieldCheck>;

export interface DraftAnswer {
  tc: string;
  accept?: Accept[];
}

export type Verdict = "correct" | "wrong" | "missed" | "undecided" | "absent" | "unchecked";
export const VERDICT_LABEL: Record<Verdict, string> = { correct: "맞음", wrong: "틀린 수정", missed: "놓침(변경 없음이라 함)", undecided: "판단 보류", absent: "초안 없음", unchecked: "기준 없음(사람 확인)" };

export interface DraftScore {
  truth: number;
  verdicts: Array<{ tc: string; verdict: Verdict; why: string }>;
  /** Changes to TCs the answer table says need none. */
  unneeded: Array<{ tc: string; kind: ProposalKind; fields: string[] }>;
  /** New TCs proposed (outside the answer table: a person checks them). */
  added: string[];
  /** Drafts that could not be read or point to an unknown TC. */
  invalid: Array<{ index: number; why: string }>;
}

function fieldFails(value: string, check: FieldCheck): string[] {
  const out: string[] = [];
  for (const t of check.has ?? []) if (!value.includes(t)) out.push(`"${t}" 없음`);
  for (const t of check.not ?? []) if (value.includes(t)) out.push(`"${t}" 남음`);
  return out;
}

/** Why the TC (after the draft) fails every alternative; empty when one holds. */
export function acceptFailures(fields: Fields, accept: Accept[]): string[] {
  const reasons: string[] = [];
  for (const alt of accept) {
    const fails = Object.entries(alt).flatMap(([f, c]) => fieldFails(fieldValue(fields, f), c).map((m) => `${f} ${m}`));
    if (fails.length === 0) return [];
    reasons.push(fails.join(", "));
  }
  return reasons;
}

export function parseDraftAnswers(raw: unknown): DraftAnswer[] {
  const o = raw as { impacted?: unknown };
  if (typeof o !== "object" || o === null || !Array.isArray(o.impacted)) throw new Error("정답표에 impacted 배열이 없음");
  return o.impacted.map((x: unknown, i) => {
    const a = x as Partial<DraftAnswer>;
    if (typeof a?.tc !== "string") throw new Error(`정답표 impacted[${i}]: tc 필요`);
    if (a.accept !== undefined) {
      if (!Array.isArray(a.accept) || a.accept.some((alt) => typeof alt !== "object" || alt === null || Array.isArray(alt))) throw new Error(`정답표 impacted[${i}].accept: 필드→{has, not} 객체의 배열`);
      for (const alt of a.accept) {
        for (const [f, c] of Object.entries(alt)) {
          const ok = (v: unknown) => v === undefined || (Array.isArray(v) && v.every((s) => typeof s === "string"));
          if (typeof c !== "object" || c === null || !ok((c as FieldCheck).has) || !ok((c as FieldCheck).not)) throw new Error(`정답표 impacted[${i}].accept "${f}": {has?: [..], not?: [..]}`);
        }
      }
    }
    return { tc: a.tc, ...(a.accept ? { accept: a.accept } : {}) };
  });
}

/**
 * Score drafts (not yet anchored) against the answer table, on the TC as it would be after
 * the draft. Text checks, not exact strings: a draft may word things its own way.
 */
export function scoreDrafts(answers: DraftAnswer[], drafts: unknown, records: Map<string, Fields>): DraftScore {
  const list = Array.isArray(drafts) ? drafts : [drafts];
  const invalid: DraftScore["invalid"] = [];
  const byTc = new Map<string, Draft>();
  for (const [index, raw] of list.entries()) {
    const d = raw as Partial<Draft>;
    if (typeof d !== "object" || d === null || typeof d.tc !== "string" || !PROPOSAL_KINDS.includes(d.kind as ProposalKind)) {
      invalid.push({ index, why: "tc·kind 형식이 아님" });
      continue;
    }
    if (d.kind !== "add" && !records.has(d.tc)) {
      invalid.push({ index, why: `TC ${d.tc} 없음` });
      continue;
    }
    if (byTc.has(d.tc)) {
      invalid.push({ index, why: `TC ${d.tc} 초안이 두 번째(첫 초안만 채점)` });
      continue;
    }
    byTc.set(d.tc, d as Draft);
  }
  const after = (d: Draft): Fields => {
    const next: Fields = { ...(records.get(d.tc) ?? {}) };
    for (const c of d.changes ?? []) if (typeof c?.field === "string" && typeof c.after === "string") next[c.field] = c.after;
    return next;
  };
  const truth = new Set(answers.map((a) => a.tc));
  const verdicts: DraftScore["verdicts"] = answers.map((a) => {
    const d = byTc.get(a.tc);
    if (!d) return { tc: a.tc, verdict: "absent", why: "이 TC의 초안이 없음" };
    if (d.kind === "undecided") return { tc: a.tc, verdict: "undecided", why: d.undecidedReason ?? "" };
    if (d.kind === "no-change") return { tc: a.tc, verdict: "missed", why: "바꿔야 하는 TC" };
    if (!a.accept) return { tc: a.tc, verdict: "unchecked", why: "정답표에 accept 없음" };
    if (d.kind === "deprecate") return { tc: a.tc, verdict: "wrong", why: "폐기가 아니라 수정 대상" };
    const fails = acceptFailures(after(d), a.accept);
    return fails.length ? { tc: a.tc, verdict: "wrong", why: fails.join(" | 또는 ") } : { tc: a.tc, verdict: "correct", why: "" };
  });
  const unneeded: DraftScore["unneeded"] = [];
  const added: string[] = [];
  for (const d of byTc.values()) {
    if (truth.has(d.tc)) continue;
    if (d.kind === "add") added.push(d.tc);
    else if (d.kind === "modify" || d.kind === "deprecate") unneeded.push({ tc: d.tc, kind: d.kind, fields: (d.changes ?? []).map((c) => c.field) });
  }
  return { truth: truth.size, verdicts, unneeded, added, invalid };
}
