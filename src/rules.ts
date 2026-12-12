import { execFile } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { executionColumnsOf, type Config, type RulesConfig } from "./config.ts";
import { isDeprecated, parseContext, requirementsOf, type Requirement } from "./context.ts";
import { HistoryStore, type Revision } from "./history.ts";
import { fieldValue, hashFields, type Fields } from "./model.ts";
import { atomicWrite, JsonStore, parseJson } from "./store.ts";

/**
 * Rules are the approved basis a TC is checked against: one row per rule in a rule tab,
 * synced and versioned like TCs (a rule's revision number is its version).
 * A change to a rule's content columns is found by hash; a person says whether it changed
 * the meaning or only the wording. Only meaning changes (and deleted rules) send the
 * TCs linked to the rule (context `requirements`) back for review.
 */
export type ChangeKind = "meaning" | "wording";

/** A person's call on one content change, kept in <rules dataDir>/classifications.json (Git). */
export interface Classification {
  rule: string;
  rev: number;
  /** Content hash after the change, so a call never sticks to different content. */
  hash: string;
  kind: ChangeKind;
  by: string;
  at: string;
}

export interface RuleChange {
  rule: string;
  rev: number;
  at: string;
  /** content: content columns changed. deleted: the rule left the tab (always a change in meaning). */
  type: "content" | "deleted";
  hash: string;
  before: Fields;
  after: Fields;
  /** Content changes only; undefined means not classified yet. */
  kind?: ChangeKind;
  by?: string;
}

export interface Rule {
  id: string;
  /** Current version: the last revision number; 0 when the rule was never synced. */
  rev: number;
  deleted: boolean;
  /** Fields of the last revision that was not a deletion (local JSON when never synced). */
  fields: Fields;
  changes: RuleChange[];
}

export interface RuleIndex {
  rules: Map<string, Rule>;
  idColumn: string;
  contentColumns: string[];
  issues: string[];
}

export const CLASSIFICATIONS_FILE = "classifications.json";
const CLASSIFICATIONS_SCHEMA = 1;

export const CHANGE_LABEL: Record<ChangeKind, string> = { meaning: "의미 변경", wording: "표현만 수정" };

export function parseChangeKind(v: string): ChangeKind | undefined {
  if (v === "meaning" || v === "의미") return "meaning";
  if (v === "wording" || v === "표현") return "wording";
  return undefined;
}

function contentOf(fields: Fields, columns: string[]): Fields {
  const out: Fields = {};
  for (const c of columns) if (fieldValue(fields, c) !== "") out[c] = fields[c]!;
  return out;
}

export async function readClassifications(dataDir: string): Promise<Classification[]> {
  let raw: unknown;
  try {
    raw = parseJson(await readFile(join(dataDir, CLASSIFICATIONS_FILE), "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error(`${CLASSIFICATIONS_FILE}을 읽지 못함 (${(e as Error).message})`);
  }
  const o = raw as { schemaVersion?: unknown; changes?: unknown };
  if (typeof o !== "object" || o === null || o.schemaVersion !== CLASSIFICATIONS_SCHEMA || !Array.isArray(o.changes)) {
    throw new Error(`${CLASSIFICATIONS_FILE}: {"schemaVersion": ${CLASSIFICATIONS_SCHEMA}, "changes": [...]} 형식이어야 함`);
  }
  return o.changes.map((c: unknown, i) => {
    const x = c as Partial<Classification>;
    if (typeof x !== "object" || x === null || typeof x.rule !== "string" || !Number.isInteger(x.rev) || typeof x.hash !== "string" || (x.kind !== "meaning" && x.kind !== "wording")) {
      throw new Error(`${CLASSIFICATIONS_FILE} changes[${i}]: rule·rev·hash·kind(meaning|wording) 필요`);
    }
    return { rule: x.rule, rev: x.rev!, hash: x.hash, kind: x.kind, by: typeof x.by === "string" ? x.by : "", at: typeof x.at === "string" ? x.at : "" };
  });
}

/** Rule versions and changes from the rule tab's history, with the classifications applied. */
export async function loadRules(cfg: RulesConfig): Promise<RuleIndex> {
  const history = new HistoryStore(cfg.dataDir);
  const issues: string[] = [];
  const classes = await readClassifications(cfg.dataDir);
  const used = new Set<Classification>();
  const rules = new Map<string, Rule>();

  for (const id of await history.ids()) {
    const revs = await history.read(id);
    const changes: RuleChange[] = [];
    let prev: Revision | undefined;
    for (const r of revs) {
      const before = prev ? contentOf(prev.fields, cfg.contentColumns) : {};
      if (r.kind === "deleted") {
        changes.push({ rule: id, rev: r.rev, at: r.at, type: "deleted", hash: "", before, after: {} });
        continue;
      }
      const after = contentOf(r.fields, cfg.contentColumns);
      const hash = hashFields(after);
      if (prev && hashFields(before) !== hash) {
        const c = classes.find((x) => x.rule === id && x.rev === r.rev && x.hash === hash);
        if (c) used.add(c);
        changes.push({ rule: id, rev: r.rev, at: r.at, type: "content", hash, before, after, ...(c ? { kind: c.kind, by: c.by } : {}) });
      }
      prev = r;
    }
    const last = revs.at(-1);
    if (!last) continue;
    rules.set(id, { id, rev: last.rev, deleted: last.kind === "deleted", fields: prev?.fields ?? {}, changes });
  }

  // Rules typed into JSON or the tab but not synced yet have no version to link against.
  const local = await new JsonStore(cfg.dataDir).readAll();
  issues.push(...local.issues.map((i) => `규칙 JSON: ${i}`));
  for (const [id, fields] of local.records) {
    if (rules.has(id)) continue;
    rules.set(id, { id, rev: 0, deleted: false, fields, changes: [] });
    issues.push(`규칙 ${id}: 아직 버전 없음(sync --apply 후 연결 가능)`);
  }
  for (const c of classes) if (!used.has(c)) issues.push(`분류 기록 ${c.rule} r${c.rev}: 해당 내용 변경이 이력에 없거나 내용이 다름(무시)`);
  return { rules, idColumn: cfg.idColumn, contentColumns: cfg.contentColumns, issues };
}

/** Meaning for the impact: deleted rules always count; undefined means a person has not classified it. */
export function changeMeaning(c: RuleChange): ChangeKind | undefined {
  return c.type === "deleted" ? "meaning" : c.kind;
}

/** Content changes nobody has classified yet. */
export function pendingChanges(index: RuleIndex): RuleChange[] {
  return [...index.rules.values()].flatMap((r) => r.changes.filter((c) => changeMeaning(c) === undefined));
}

/** Record a person's call on one content change (replaces an earlier call on the same change). */
export async function classify(cfg: RulesConfig, index: RuleIndex, ruleId: string, rev: number, kind: ChangeKind, by: string, at = today()): Promise<Classification> {
  const rule = index.rules.get(ruleId);
  if (!rule) throw new Error(`규칙 "${ruleId}" 없음`);
  const change = rule.changes.find((c) => c.rev === rev);
  if (!change) throw new Error(`규칙 ${ruleId} r${rev}은 내용 변경이 아님 (내용 변경: ${rule.changes.filter((c) => c.type === "content").map((c) => `r${c.rev}`).join(", ") || "없음"})`);
  if (change.type === "deleted") throw new Error(`규칙 ${ruleId} r${rev}은 삭제: 분류 없이 의미 변경으로 봄`);
  const list = (await readClassifications(cfg.dataDir)).filter((c) => !(c.rule === ruleId && c.rev === rev));
  const entry: Classification = { rule: ruleId, rev, hash: change.hash, kind, by, at };
  list.push(entry);
  list.sort((a, b) => a.rule.localeCompare(b.rule) || a.rev - b.rev);
  await mkdir(cfg.dataDir, { recursive: true });
  await atomicWrite(join(cfg.dataDir, CLASSIFICATIONS_FILE), JSON.stringify({ schemaVersion: CLASSIFICATIONS_SCHEMA, changes: list }, null, 2) + "\n");
  return entry;
}

/**
 * current: no change since the reviewed version. wording: only wording changes since.
 * meaning: a meaning change or deletion since (review the TC). pending: a change waits for classification.
 * missing: no such rule. ahead: reviewed version is newer than the rule. unsynced: the rule has no version yet.
 */
export type LinkState = "current" | "wording" | "meaning" | "pending" | "missing" | "ahead" | "unsynced";

export interface LinkStatus {
  rule: string;
  reviewed: number;
  current: number;
  state: LinkState;
  /** Changes after the reviewed version. */
  changes: RuleChange[];
}

export function linkStatus(index: RuleIndex, req: Requirement): LinkStatus {
  const rule = index.rules.get(req.id);
  const base = { rule: req.id, reviewed: req.rev, current: rule?.rev ?? 0, changes: [] as RuleChange[] };
  if (!rule) return { ...base, state: "missing" };
  if (rule.rev === 0) return { ...base, state: "unsynced" };
  if (req.rev > rule.rev) return { ...base, state: "ahead" };
  const changes = rule.changes.filter((c) => c.rev > req.rev);
  const kinds = changes.map(changeMeaning);
  const state: LinkState = kinds.includes("meaning") ? "meaning" : kinds.includes(undefined) ? "pending" : changes.length ? "wording" : "current";
  return { ...base, changes, state };
}

/**
 * review: a linked rule changed in meaning. pending: wait for classification. broken: bad links.
 * ok: every link is up to date. unlinked: no rule linked. deprecated: not a test target.
 */
export type ImpactState = "broken" | "review" | "pending" | "ok" | "unlinked" | "deprecated";

export interface TcImpact {
  name: string;
  state: ImpactState;
  links: LinkStatus[];
  /** Context errors about requirements (format). */
  errors: string[];
}

export const IMPACT_ORDER: readonly ImpactState[] = ["broken", "review", "pending", "unlinked", "ok", "deprecated"];
export const IMPACT_LABEL: Record<ImpactState, string> = { broken: "연결 오류", review: "다시 볼 TC", pending: "분류 대기", unlinked: "연결 없음", ok: "최신", deprecated: "폐기" };

export function impactOf(name: string, fields: Fields, contextColumn: string, index: RuleIndex): TcImpact {
  const cell = fieldValue(fields, contextColumn);
  if (isDeprecated(cell)) return { name, state: "deprecated", links: [], errors: [] };
  const ctx = parseContext(cell);
  const errors = ctx.value ? ctx.errors.filter((e) => e.startsWith('"requirements"')) : ctx.errors.map((e) => `맥락 오류: ${e}`);
  const links = requirementsOf(ctx.value).map((r) => linkStatus(index, r));
  const states = new Set(links.map((l) => l.state));
  let state: ImpactState;
  if (errors.length || states.has("missing") || states.has("ahead")) state = "broken";
  else if (links.length === 0) state = "unlinked";
  else if (states.has("meaning")) state = "review";
  else if (states.has("pending") || states.has("unsynced")) state = "pending";
  else state = "ok";
  return { name, state, links, errors };
}

/** One line per link that is not plainly up to date. */
export function linkText(l: LinkStatus): string {
  const since = (kinds: RuleChange[]) => kinds.map((c) => `r${c.rev} ${c.type === "deleted" ? "삭제" : c.kind ? CHANGE_LABEL[c.kind] : "분류 필요"}`).join(", ");
  switch (l.state) {
    case "missing":
      return `규칙 "${l.rule}" 없음`;
    case "ahead":
      return `규칙 ${l.rule}: 검토 버전 r${l.reviewed}이 현재 r${l.current}보다 큼`;
    case "unsynced":
      return `규칙 ${l.rule}: 아직 버전 없음(규칙 탭 sync 전)`;
    case "current":
      return l.reviewed === l.current ? `규칙 ${l.rule} r${l.current} 검토됨` : `규칙 ${l.rule} r${l.reviewed} 검토됨(현재 r${l.current}, 내용 변경 없음)`;
    default:
      return `규칙 ${l.rule} r${l.reviewed}→r${l.current}: ${since(l.changes)}`;
  }
}

/** Today in local time, YYYY-MM-DD. */
export function today(d = new Date()): string {
  const p = (n: number) => `${n}`.padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Git user.name in a folder (the reviewer name); undefined when unset or Git is missing. */
export function gitUserName(cwd: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile("git", ["config", "user.name"], { cwd, windowsHide: true }, (err, stdout) => {
      const name = err ? "" : stdout.trim();
      resolve(name === "" ? undefined : name);
    });
  });
}

/** Context cell with the link to `ruleId` replaced by `req`, or removed when `req` is undefined. */
export function withRequirement(cell: string, ruleId: string, req: Requirement | undefined): string {
  const ctx = parseContext(cell);
  if (cell.trim() !== "" && !ctx.value) throw new Error(`맥락 오류: ${ctx.errors.join("; ")} (먼저 맥락 칸을 고치세요)`);
  const value = { ...(ctx.value ?? {}) };
  const list = Array.isArray(value.requirements) ? [...value.requirements] : [];
  const at = list.findIndex((r) => typeof r === "object" && r !== null && (r as Requirement).id === ruleId);
  if (req) {
    if (at >= 0) list[at] = req;
    else list.push(req);
  } else if (at >= 0) list.splice(at, 1);
  if (list.length) value.requirements = list;
  else delete value.requirements;
  return Object.keys(value).length ? JSON.stringify(value) : "";
}

/** Link a TC to a rule at the rule's current version (linking means the person checked them together). */
export function linkTc(fields: Fields, contextColumn: string, index: RuleIndex, ruleId: string, by: string, at = today()): Fields {
  const rule = index.rules.get(ruleId);
  if (!rule) throw new Error(`규칙 "${ruleId}" 없음`);
  if (rule.deleted) throw new Error(`규칙 ${ruleId}는 삭제됨`);
  if (rule.rev === 0) throw new Error(`규칙 ${ruleId}는 아직 버전 없음: 규칙 탭을 sync --apply 한 뒤 연결`);
  return { ...fields, [contextColumn]: withRequirement(fieldValue(fields, contextColumn), ruleId, { id: ruleId, rev: rule.rev, by, at }) };
}

export function unlinkTc(fields: Fields, contextColumn: string, ruleId: string): Fields {
  return { ...fields, [contextColumn]: withRequirement(fieldValue(fields, contextColumn), ruleId, undefined) };
}

export interface ReviewResult {
  fields: Fields;
  updated: Array<{ rule: string; from: number; to: number }>;
  skipped: Array<{ rule: string; why: string }>;
}

/**
 * "No change needed": move the reviewed version of the TC's links (or one rule's) up to the
 * rule's current version. Deleted, missing or unversioned rules are skipped with a reason.
 */
export function reviewTc(fields: Fields, contextColumn: string, index: RuleIndex, by: string, at = today(), onlyRule?: string): ReviewResult {
  const ctx = parseContext(fieldValue(fields, contextColumn));
  const reqs = requirementsOf(ctx.value).filter((r) => !onlyRule || r.id === onlyRule);
  if (onlyRule && reqs.length === 0) throw new Error(`이 TC는 규칙 ${onlyRule}에 연결돼 있지 않음`);
  let cell = fieldValue(fields, contextColumn);
  const updated: ReviewResult["updated"] = [];
  const skipped: ReviewResult["skipped"] = [];
  for (const r of reqs) {
    const rule = index.rules.get(r.id);
    if (!rule) skipped.push({ rule: r.id, why: "없는 규칙: 연결을 고치거나 지우세요" });
    else if (rule.deleted) skipped.push({ rule: r.id, why: "삭제된 규칙: TC를 고치거나 연결을 지우세요" });
    else if (rule.rev === 0) skipped.push({ rule: r.id, why: "아직 버전 없음" });
    else if (r.rev > rule.rev) skipped.push({ rule: r.id, why: `검토 버전 r${r.rev}이 현재 r${rule.rev}보다 큼` });
    else if (r.rev === rule.rev) continue;
    else {
      cell = withRequirement(cell, r.id, { id: r.id, rev: rule.rev, by, at });
      updated.push({ rule: r.id, from: r.rev, to: rule.rev });
    }
  }
  return { fields: { ...fields, [contextColumn]: cell }, updated, skipped };
}

// ---------- link candidates (keyword match, no LLM) ----------

/**
 * Terms of a text: Hangul runs as character bigrams (Korean words carry particles, so whole
 * words rarely match), numbers with the Hangul unit right after them ("5회"), Latin words.
 */
export function terms(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/\p{N}+\p{Script=Hangul}?|\p{Script=Hangul}+|[A-Za-z]{2,}/gu)) {
    const t = m[0];
    if (/^\p{Script=Hangul}+$/u.test(t)) {
      for (let i = 0; i + 2 <= t.length; i++) out.add(t.slice(i, i + 2));
    } else out.add(t.toLowerCase());
  }
  return out;
}

export interface Candidate {
  tc: string;
  rule: string;
  /** Share of the rule's (IDF-weighted) terms found in the TC, 0..1. */
  score: number;
  shared: string[];
}

export interface CandidateInput {
  tcs: Array<{ name: string; text: string; linked: string[] }>;
  rules: Array<{ id: string; text: string }>;
  /** Lowest score to suggest. Default 0.3. */
  min?: number;
  /** Most suggestions per TC. Default 3. */
  top?: number;
}

/** Score every TC against every rule; suggest the best unlinked pairs and score the existing links. */
export function linkCandidates(input: CandidateInput): { candidates: Candidate[]; links: Candidate[] } {
  const min = input.min ?? 0.3;
  const top = input.top ?? 3;
  const ruleTerms = input.rules.map((r) => ({ id: r.id, terms: terms(r.text) }));
  const df = new Map<string, number>();
  for (const r of ruleTerms) for (const t of r.terms) df.set(t, (df.get(t) ?? 0) + 1);
  const idf = (t: string) => Math.log(1 + ruleTerms.length / (df.get(t) ?? 1));
  const candidates: Candidate[] = [];
  const links: Candidate[] = [];
  for (const tc of input.tcs) {
    const have = terms(tc.text);
    const scored: Candidate[] = [];
    for (const r of ruleTerms) {
      const total = [...r.terms].reduce((s, t) => s + idf(t), 0);
      if (total === 0) continue;
      const shared = [...r.terms].filter((t) => have.has(t));
      const score = Math.round((shared.reduce((s, t) => s + idf(t), 0) / total) * 1000) / 1000;
      const c = { tc: tc.name, rule: r.id, score, shared };
      if (tc.linked.includes(r.id)) links.push(c);
      else scored.push(c);
    }
    candidates.push(...scored.filter((c) => c.score >= min).sort((a, b) => b.score - a.score || a.rule.localeCompare(b.rule)).slice(0, top));
  }
  return { candidates, links };
}

/** Candidates for local TCs (DEPRECATED left out) against every versioned, live rule. */
export function candidatesFor(cfg: Config, contextColumn: string, index: RuleIndex, records: Array<{ name: string; fields: Fields }>, min?: number): { candidates: Candidate[]; links: Candidate[] } {
  const skip = [cfg.idColumn, contextColumn, ...executionColumnsOf(cfg)];
  return linkCandidates({
    tcs: records
      .filter((r) => !isDeprecated(fieldValue(r.fields, contextColumn)))
      .map((r) => ({ name: r.name, text: tcText(r.fields, skip), linked: requirementsOf(parseContext(fieldValue(r.fields, contextColumn)).value).map((x) => x.id) })),
    rules: [...index.rules.values()].filter((r) => !r.deleted && r.rev > 0).map((r) => ({ id: r.id, text: ruleText(r, index.idColumn) })),
    min,
  });
}

/** Text of a TC for matching: definition fields other than the ID and context columns. */
export function tcText(fields: Fields, skip: string[]): string {
  return Object.entries(fields)
    .filter(([k]) => !skip.includes(k))
    .map(([, v]) => v)
    .join("\n");
}

/** Text of a rule for matching: every column except the rule ID. */
export function ruleText(rule: Rule, idColumn: string): string {
  return tcText(rule.fields, [idColumn]);
}

// ---------- baseline against a hand-made answer table ----------

/**
 * Answer table for a synthetic sample: which TCs truly need a change after the rule changes,
 * and which rules each TC truly follows. Committed with the sample; also for REQ-0014/0015.
 */
export interface Answers {
  schemaVersion: 1;
  impacted: Array<{ tc: string; rules: string[]; expected?: string }>;
  /** True rule links per TC (TCs following no rule may be left out). */
  links: Record<string, string[]>;
}

export function parseAnswers(raw: unknown): Answers {
  const o = raw as Partial<Answers>;
  if (typeof o !== "object" || o === null || o.schemaVersion !== 1 || !Array.isArray(o.impacted) || typeof o.links !== "object" || o.links === null) {
    throw new Error('정답표: {"schemaVersion": 1, "impacted": [{"tc", "rules"}], "links": {"<TC>": ["<규칙>"]}} 형식이어야 함');
  }
  for (const [i, x] of o.impacted.entries()) {
    if (typeof x?.tc !== "string" || !Array.isArray(x.rules)) throw new Error(`정답표 impacted[${i}]: tc·rules 필요`);
  }
  return o as Answers;
}

export interface Evaluation {
  truth: number;
  found: string[];
  missed: Array<{ tc: string; state: ImpactState; why: string }>;
  falseAlarms: Array<{ tc: string; why: string }>;
  pending: string[];
  /** Truly impacted TCs that have no (right) link: is the right rule among the keyword candidates? */
  candidateRecall: { needed: number; suggested: string[]; notSuggested: string[] };
  /** Existing links that the answer table does not have. */
  wrongLinks: Array<{ tc: string; rule: string }>;
  /** Links the answer table has that the TCs do not. */
  missingLinks: Array<{ tc: string; rule: string }>;
}

export function evaluate(impacts: TcImpact[], answers: Answers, candidates: Candidate[]): Evaluation {
  const truth = new Map(answers.impacted.map((x) => [x.tc, x.rules]));
  const byName = new Map(impacts.map((i) => [i.name, i]));
  const found: string[] = [];
  const missed: Evaluation["missed"] = [];
  for (const [tc, rules] of truth) {
    const imp = byName.get(tc);
    if (!imp) {
      missed.push({ tc, state: "unlinked", why: "TC가 없음" });
      continue;
    }
    if (imp.state === "review") {
      found.push(tc);
      continue;
    }
    const linked = imp.links.map((l) => l.rule);
    const why =
      imp.state === "unlinked" ? "연결 없음"
      : imp.state === "pending" ? "변경 분류 대기"
      : !rules.some((r) => linked.includes(r)) ? `다른 규칙에 연결됨(${linked.join(", ")}), 정답 규칙 ${rules.join(", ")}`
      : IMPACT_LABEL[imp.state];
    missed.push({ tc, state: imp.state, why });
  }
  const falseAlarms = impacts
    .filter((i) => i.state === "review" && !truth.has(i.name))
    .map((i) => ({ tc: i.name, why: i.links.filter((l) => l.state === "meaning").map((l) => `${l.rule} 의미 변경${(answers.links[i.name] ?? []).includes(l.rule) ? "(연결은 맞지만 이 TC는 바뀔 필요 없음)" : "(잘못 연결)"}`).join(", ") }));

  const suggested: string[] = [];
  const notSuggested: string[] = [];
  for (const [tc, rules] of truth) {
    const imp = byName.get(tc);
    if (!imp || imp.links.some((l) => rules.includes(l.rule))) continue;
    (candidates.some((c) => c.tc === tc && rules.includes(c.rule)) ? suggested : notSuggested).push(tc);
  }
  const wrongLinks: Evaluation["wrongLinks"] = [];
  const missingLinks: Evaluation["missingLinks"] = [];
  for (const imp of impacts) {
    const right = answers.links[imp.name] ?? [];
    for (const l of imp.links) if (!right.includes(l.rule)) wrongLinks.push({ tc: imp.name, rule: l.rule });
    for (const r of right) if (!imp.links.some((l) => l.rule === r)) missingLinks.push({ tc: imp.name, rule: r });
  }
  return {
    truth: truth.size,
    found,
    missed,
    falseAlarms,
    pending: impacts.filter((i) => i.state === "pending").map((i) => i.name),
    candidateRecall: { needed: suggested.length + notSuggested.length, suggested, notSuggested },
    wrongLinks,
    missingLinks,
  };
}
