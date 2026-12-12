import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { executionColumnsOf, type Config, type Source } from "./config.ts";
import { parseContext, requirementsOf } from "./context.ts";
import { HistoryStore } from "./history.ts";
import { fieldValue, hashFields, type Fields } from "./model.ts";
import { linkStatus, today, withRequirement, type RuleIndex } from "./rules.ts";
import { atomicWrite, JsonStore, parseJson } from "./store.ts";

/**
 * A proposal to bring one TC back in line with its rules (recovery), written by a person
 * or by Claude/Codex in a conversation, reviewed whole in the dashboard, and applied to
 * local JSON only when nothing it was based on has changed since. The sheet follows
 * through the usual Preview -> apply.
 *
 * modify: change fields. add: a new TC. deprecate: context status "deprecated".
 * no-change: the TC is fine as it is (moves the reviewed rule versions up).
 * undecided: the author could not decide; shown as work left, never approvable.
 */
export type ProposalKind = "modify" | "add" | "deprecate" | "no-change" | "undecided";
export const PROPOSAL_KINDS: readonly ProposalKind[] = ["modify", "add", "deprecate", "no-change", "undecided"];
export const KIND_LABEL: Record<ProposalKind, string> = { modify: "수정", add: "추가", deprecate: "폐기", "no-change": "변경 없음", undecided: "판단 보류" };

export type Author = "human" | "claude" | "codex";
export const AUTHORS: readonly Author[] = ["human", "claude", "codex"];

export interface FieldChange {
  field: string;
  before: string;
  after: string;
  reason: string;
}

/** Rule the proposal answers to: the TC's reviewed version (null when not linked yet) and the rule version it was written against. */
export interface RuleRef {
  id: string;
  from: number | null;
  to: number;
}

export interface Proposal {
  schemaVersion: 1;
  id: string;
  kind: ProposalKind;
  tc: string;
  /** TC as the proposal saw it: last revision number (null: no history or a new TC) and content hash (null for add). */
  base: { rev: number | null; hash: string | null };
  rules: RuleRef[];
  changes: FieldChange[];
  /** Intent of the TC that stays. */
  kept: string;
  /** Intent that changes (also the reason for a deprecation). */
  changed: string;
  /** Why the author could not decide (undecided only). */
  undecidedReason: string;
  author: Author;
  createdAt: string;
  status: "open" | "applied" | "rejected";
  review?: { decision: "applied" | "rejected"; by: string; at: string; note: string; edited: Array<{ field: string; proposed: string }> };
}

/** What an author writes; the tool fills in the base, the before values and the rule versions. */
export interface Draft {
  tc: string;
  kind: ProposalKind;
  author: Author;
  changes?: Array<{ field: string; after: string; reason: string; before?: string }>;
  /** Rule IDs the proposal answers to. Omitted: the TC's links whose rule moved past the reviewed version. */
  rules?: string[];
  kept?: string;
  changed?: string;
  undecidedReason?: string;
}

const SCHEMA = 1;

export class ProposalStore {
  readonly dir: string;

  constructor(dataDir: string) {
    this.dir = join(dataDir, "proposals");
  }

  async list(): Promise<{ proposals: Proposal[]; issues: string[] }> {
    let names: string[] = [];
    try {
      names = await readdir(this.dir);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    const proposals: Proposal[] = [];
    const issues: string[] = [];
    for (const name of names.filter((n) => n.endsWith(".json")).sort()) {
      try {
        proposals.push(checkProposal(parseJson(await readFile(join(this.dir, name), "utf8")), name));
      } catch (e) {
        issues.push(`수정안 ${name}: ${(e as Error).message}`);
      }
    }
    proposals.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.tc.localeCompare(b.tc) || a.id.localeCompare(b.id));
    return { proposals, issues };
  }

  async read(id: string): Promise<Proposal> {
    if (!isProposalId(id)) throw new Error(`수정안 ID "${id}" 형식이 아님`);
    let text: string;
    try {
      text = await readFile(join(this.dir, `${id}.json`), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new Error(`수정안 "${id}" 없음`);
      throw e;
    }
    return checkProposal(parseJson(text), `${id}.json`);
  }

  async write(p: Proposal): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await atomicWrite(join(this.dir, `${p.id}.json`), JSON.stringify(p, null, 2) + "\n");
  }
}

export function isProposalId(id: string): boolean {
  return /^P-\d{8}-\d{6}-[0-9a-f]{4}$/.test(id);
}

function newId(now: Date, taken: Set<string>): string {
  const p = (n: number) => `${n}`.padStart(2, "0");
  const stamp = `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}`;
  for (;;) {
    const id = `P-${stamp}-${randomBytes(2).toString("hex")}`;
    if (!taken.has(id)) return id;
  }
}

function checkProposal(raw: unknown, where: string): Proposal {
  const p = raw as Partial<Proposal>;
  if (typeof p !== "object" || p === null || p.schemaVersion !== SCHEMA) throw new Error(`schemaVersion ${SCHEMA}이 아님`);
  if (typeof p.id !== "string" || `${p.id}.json` !== where) throw new Error("id가 파일 이름과 다름");
  if (!PROPOSAL_KINDS.includes(p.kind as ProposalKind) || typeof p.tc !== "string" || !Array.isArray(p.changes) || !Array.isArray(p.rules) || typeof p.base !== "object" || p.base === null) {
    throw new Error("kind·tc·base·rules·changes 형식이 아님");
  }
  if (p.status !== "open" && p.status !== "applied" && p.status !== "rejected") throw new Error("status는 open·applied·rejected");
  return p as Proposal;
}

/** What the proposal needs to see: the Suite's local JSON and history, and the rule index. */
export interface ProposalContext {
  cfg: Config;
  src: Source;
  rules?: RuleIndex;
}

/** Columns a proposal may not change: the ID, the tool-managed context, and run results. */
function lockedColumns(cfg: Config): string[] {
  return [cfg.idColumn, ...(cfg.contextColumn ? [cfg.contextColumn] : []), ...executionColumnsOf(cfg)];
}

async function lastRev(src: Source, id: string): Promise<number | null> {
  const last = (await new HistoryStore(src.dataDir).read(id)).at(-1);
  return last && last.kind !== "deleted" ? last.rev : null;
}

/** Turn drafts into proposals anchored to the current TC and rule versions. Throws per draft with a reason. */
export async function anchorDraft(ctx: ProposalContext, raw: unknown, now = new Date(), taken = new Set<string>()): Promise<Proposal> {
  const d = raw as Partial<Draft>;
  if (typeof d !== "object" || d === null) throw new Error("초안은 객체여야 함");
  if (typeof d.tc !== "string" || d.tc.trim() === "") throw new Error("tc(대상 TC ID)가 필요함");
  if (!PROPOSAL_KINDS.includes(d.kind as ProposalKind)) throw new Error(`kind는 ${PROPOSAL_KINDS.join("·")} 중 하나`);
  if (!AUTHORS.includes(d.author as Author)) throw new Error(`author는 ${AUTHORS.join("·")} 중 하나`);
  const kind = d.kind as ProposalKind;
  const { cfg, src } = ctx;
  const local = await new JsonStore(src.dataDir).readAll();
  if (local.unreadable.includes(JsonStore.fileName(d.tc))) throw new Error(`TC ${d.tc}의 JSON을 읽지 못함: 먼저 고치세요`);
  const current = local.records.get(d.tc);
  if (kind === "add" && current) throw new Error(`TC ${d.tc}가 이미 있음(추가는 새 ID)`);
  if (kind !== "add" && !current) throw new Error(`TC ${d.tc} 없음`);

  const drafted = d.changes ?? [];
  if (!Array.isArray(drafted)) throw new Error("changes는 배열");
  const locked = lockedColumns(cfg);
  const seen = new Set<string>();
  const changes: FieldChange[] = drafted.map((c, i) => {
    const where = `changes[${i}]`;
    if (typeof c?.field !== "string" || c.field.trim() === "" || typeof c.after !== "string") throw new Error(`${where}: field·after(문자열) 필요`);
    if (locked.includes(c.field)) throw new Error(`${where}: "${c.field}"는 수정안으로 바꾸지 않음(ID·맥락·실행 값 열)`);
    if (seen.has(c.field)) throw new Error(`${where}: "${c.field}"가 두 번 있음`);
    seen.add(c.field);
    if (typeof c.reason !== "string" || c.reason.trim() === "") throw new Error(`${where}: "${c.field}" 바꾸는 이유(reason)가 필요함`);
    const before = fieldValue(current, c.field);
    if (c.before !== undefined && c.before !== before) throw new Error(`${where}: "${c.field}"의 before가 지금 값과 다름(지금: ${JSON.stringify(before)}). 최신 TC로 다시 쓰세요`);
    if (c.after === before) throw new Error(`${where}: "${c.field}" after가 지금 값과 같음`);
    return { field: c.field, before, after: c.after, reason: c.reason.trim() };
  });
  if ((kind === "modify" || kind === "add") && changes.length === 0) throw new Error(`${KIND_LABEL[kind]}에는 changes가 필요함`);
  if ((kind === "no-change" || kind === "deprecate") && changes.length > 0) throw new Error(`${KIND_LABEL[kind]}에는 changes를 두지 않음`);
  if (kind === "undecided" && (typeof d.undecidedReason !== "string" || d.undecidedReason.trim() === "")) throw new Error("판단 보류에는 undecidedReason이 필요함");
  if (kind === "deprecate" && (typeof d.changed !== "string" || d.changed.trim() === "")) throw new Error("폐기에는 이유(changed)가 필요함");

  const rules = await ruleRefs(ctx, d, current);
  if ((rules.length > 0 || kind === "deprecate") && !cfg.contextColumn) throw new Error("설정 contextColumn이 없어 규칙 검토 버전·폐기 표시를 쓸 수 없음");
  return {
    schemaVersion: SCHEMA,
    id: newId(now, taken),
    kind,
    tc: d.tc,
    base: kind === "add" ? { rev: null, hash: null } : { rev: await lastRev(src, d.tc), hash: hashFields(current!) },
    rules,
    changes,
    kept: typeof d.kept === "string" ? d.kept : "",
    changed: typeof d.changed === "string" ? d.changed : "",
    undecidedReason: typeof d.undecidedReason === "string" ? d.undecidedReason : "",
    author: d.author as Author,
    createdAt: now.toISOString(),
    status: "open",
  };
}

async function ruleRefs(ctx: ProposalContext, d: Partial<Draft>, current: Fields | undefined): Promise<RuleRef[]> {
  const { cfg, rules } = ctx;
  const reqs = cfg.contextColumn ? requirementsOf(parseContext(fieldValue(current, cfg.contextColumn)).value) : [];
  if (d.rules !== undefined) {
    if (!Array.isArray(d.rules) || d.rules.some((r) => typeof r !== "string")) throw new Error("rules는 규칙 ID 문자열 배열");
    if (d.rules.length && !rules) throw new Error("설정 rules(규칙 탭)가 없음");
    return [...new Set(d.rules)].map((id) => {
      const rule = rules!.rules.get(id);
      if (!rule) throw new Error(`규칙 "${id}" 없음`);
      if (rule.deleted || rule.rev === 0) throw new Error(`규칙 ${id}는 ${rule.deleted ? "삭제됨" : "아직 버전 없음"}`);
      return { id, from: reqs.find((r) => r.id === id)?.rev ?? null, to: rule.rev };
    });
  }
  if (!rules) return [];
  // Default: the links that moved on since the TC was last checked.
  return reqs
    .map((r) => linkStatus(rules, r))
    .filter((l) => l.state === "meaning" || l.state === "pending" || l.state === "wording")
    .map((l) => ({ id: l.rule, from: l.reviewed, to: l.current }));
}

/** Reasons the proposal cannot be applied now; empty means it can. */
export async function blockers(ctx: ProposalContext, p: Proposal): Promise<string[]> {
  const out: string[] = [];
  if (p.status !== "open") out.push(`이미 ${p.status === "applied" ? "적용" : "거절"}됨`);
  if (p.kind === "undecided") out.push(`판단 보류: ${p.undecidedReason}`);
  const local = await new JsonStore(ctx.src.dataDir).readAll();
  if (local.unreadable.includes(JsonStore.fileName(p.tc))) out.push(`TC ${p.tc}의 JSON을 읽지 못함`);
  const current = local.records.get(p.tc);
  if (p.kind === "add") {
    if (current) out.push(`TC ${p.tc}가 그사이 생김`);
  } else if (!current) {
    out.push(`TC ${p.tc}가 그사이 없어짐`);
  } else {
    if (hashFields(current) !== p.base.hash) out.push(`수정안 이후 TC ${p.tc}의 내용이 바뀜`);
    const rev = await lastRev(ctx.src, p.tc);
    if (rev !== p.base.rev) out.push(`수정안 이후 TC Revision이 ${p.base.rev === null ? "없음" : `r${p.base.rev}`} → ${rev === null ? "없음" : `r${rev}`}로 바뀜`);
  }
  for (const r of p.rules) {
    const rule = ctx.rules?.rules.get(r.id);
    if (!rule) out.push(`규칙 ${r.id} 없음`);
    else if (rule.deleted) out.push(`규칙 ${r.id}가 삭제됨`);
    else if (rule.rev !== r.to) out.push(`수정안 이후 규칙 ${r.id}가 r${r.to} → r${rule.rev}로 바뀜`);
  }
  return out;
}

/** Fields the TC gets when the proposal (with the reviewer's After edits) is applied. */
export function appliedFields(cfg: Config, p: Proposal, current: Fields | undefined, by: string, at: string): Fields {
  let next: Fields = p.kind === "add" ? { [cfg.idColumn]: p.tc } : { ...current };
  for (const c of p.changes) next[c.field] = c.after;
  const col = cfg.contextColumn;
  if (col && p.kind === "deprecate") {
    const ctx = parseContext(fieldValue(next, col));
    if (fieldValue(next, col).trim() !== "" && !ctx.value) throw new Error(`맥락 오류: ${ctx.errors.join("; ")}`);
    next = { ...next, [col]: JSON.stringify({ ...(ctx.value ?? {}), status: "deprecated", reason: p.changed }) };
  }
  if (col) for (const r of p.rules) next = { ...next, [col]: withRequirement(fieldValue(next, col), r.id, { id: r.id, rev: r.to, by, at }) };
  return next;
}

export class ProposalBlockedError extends Error {}

/**
 * Approve the proposal as a whole and write it to local JSON. `edits` replace After values
 * of fields the proposal already changes (the reviewer's corrections); they are recorded.
 */
export async function approve(ctx: ProposalContext, p: Proposal, by: string, edits: Record<string, string> = {}, note = "", at = today()): Promise<{ proposal: Proposal; fields: Fields }> {
  const stop = await blockers(ctx, p);
  if (stop.length) throw new ProposalBlockedError(stop.join("; "));
  const edited: Array<{ field: string; proposed: string }> = [];
  const changes = p.changes.map((c) => {
    if (!(c.field in edits) || edits[c.field] === c.after) return c;
    if (typeof edits[c.field] !== "string") throw new ProposalBlockedError(`"${c.field}" 수정값은 문자열`);
    edited.push({ field: c.field, proposed: c.after });
    return { ...c, after: edits[c.field]! };
  });
  for (const f of Object.keys(edits)) if (!p.changes.some((c) => c.field === f)) throw new ProposalBlockedError(`"${f}"는 이 수정안이 바꾸는 필드가 아님(승인 전 수정은 After만)`);
  const store = new JsonStore(ctx.src.dataDir);
  const current = (await store.readAll()).records.get(p.tc);
  const fields = appliedFields(ctx.cfg, { ...p, changes }, current, by, at);
  await store.write(p.tc, fields);
  const done: Proposal = { ...p, changes, status: "applied", review: { decision: "applied", by, at, note, edited } };
  await new ProposalStore(ctx.src.dataDir).write(done);
  return { proposal: done, fields };
}

export async function reject(ctx: ProposalContext, p: Proposal, by: string, note = "", at = today()): Promise<Proposal> {
  if (p.status !== "open") throw new ProposalBlockedError(`이미 ${p.status === "applied" ? "적용" : "거절"}됨`);
  const done: Proposal = { ...p, status: "rejected", review: { decision: "rejected", by, at, note, edited: [] } };
  await new ProposalStore(ctx.src.dataDir).write(done);
  return done;
}

/** Anchor every draft; returns the proposals that could be made and the reasons for the rest. */
export async function anchorDrafts(ctx: ProposalContext, raw: unknown, now = new Date()): Promise<{ proposals: Proposal[]; errors: Array<{ index: number; tc: string; error: string }> }> {
  const list = Array.isArray(raw) ? raw : [raw];
  const taken = new Set((await new ProposalStore(ctx.src.dataDir).list()).proposals.map((p) => p.id));
  const proposals: Proposal[] = [];
  const errors: Array<{ index: number; tc: string; error: string }> = [];
  for (const [index, d] of list.entries()) {
    try {
      const p = await anchorDraft(ctx, d, now, taken);
      taken.add(p.id);
      proposals.push(p);
    } catch (e) {
      errors.push({ index, tc: typeof (d as Draft)?.tc === "string" ? (d as Draft).tc : "?", error: (e as Error).message });
    }
  }
  return { proposals, errors };
}
