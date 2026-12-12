import { BROKEN, checkRefs, findNotes, type CedIndex, type CedNote } from "./ced.ts";
import { parseContext, requirementsOf } from "./context.ts";
import { expand, type Fragments } from "./fragments.ts";
import type { Fields } from "./model.ts";
import { linkStatus, linkText, type RuleIndex } from "./rules.ts";

/**
 * TestCase Health: the state of the TC itself, apart from the product's Pass/Fail.
 * Diagnosed from what is already there (context, CED, fragments, history, sheet conflicts);
 * the only human input is the context keys `status` and `reviewedAt`.
 */
export type HealthState = "DEPRECATED" | "BROKEN" | "CONFLICTED" | "STALE" | "UNVERIFIED" | "VALID";

/** Most pressing first; a TC shows the first state any reason gives it. */
export const HEALTH_ORDER: readonly HealthState[] = ["DEPRECATED", "BROKEN", "CONFLICTED", "STALE", "UNVERIFIED", "VALID"];

export interface HealthReason {
  state: Exclude<HealthState, "VALID">;
  detail: string;
}

export interface Health {
  state: HealthState;
  reasons: HealthReason[];
}

export interface HealthInput {
  name: string;
  fields: Fields;
  contextColumn?: string;
  /** Undefined or without notes: references cannot be checked (UNVERIFIED, not BROKEN). */
  ced?: CedIndex;
  fragments?: Fragments;
  /** Time of the TC's last revision in history (ISO); undefined when it has none. */
  lastRevisionAt?: string;
  /**
   * Rule versions for context `requirements`. Undefined: no rule tab configured.
   * For linked rules, staleness is judged by the reviewed rule version, not by the TC's last edit.
   */
  rules?: RuleIndex;
  /**
   * Sheet comparison for this TC. Undefined: the sheet was not read, so conflicts are unknown.
   * conflicts: merge conflicts; held: why the record was held back from the sync.
   */
  sheet?: { conflicts: string[]; held?: string };
}

const REFS_BROKEN_LABEL: Record<string, string> = { "missing-note": "깨진 CED 참조", "bad-context": "맥락 오류", "column-case": "컬럼 대소문자" };

/** Time a reviewedAt date stands for: the end of that day (UTC). */
function reviewedUntil(date: string): number {
  return Date.parse(`${date}T23:59:59.999Z`);
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

export function diagnose(input: HealthInput): Health {
  const reasons: HealthReason[] = [];
  const add = (state: HealthReason["state"], detail: string) => reasons.push({ state, detail });

  const ctxCell = input.contextColumn ? (input.fields[input.contextColumn] ?? "") : "";
  const ctx = input.contextColumn ? parseContext(ctxCell) : { errors: [] as string[] };
  if (ctx.value?.status === "deprecated") {
    const why = typeof ctx.value.reason === "string" && ctx.value.reason.trim() !== "" ? `: ${ctx.value.reason}` : "";
    add("DEPRECATED", `맥락 status "deprecated"${why}`);
  }

  // Structure: fragment references that resolve to nothing.
  if (input.fragments) {
    const unknown = new Set<string>();
    for (const [k, v] of Object.entries(input.fields)) if (k !== input.contextColumn) for (const u of expand(v, input.fragments).unknown) unknown.add(u);
    if (unknown.size) add("BROKEN", `모르는 조각: ${[...unknown].map((u) => "@" + u).join(", ")}`);
  }
  if (input.sheet?.held) add("BROKEN", `시트 대조 보류: ${input.sheet.held}`);
  for (const c of input.sheet?.conflicts ?? []) add("CONFLICTED", c);

  // Context and references.
  if (!input.contextColumn) {
    add("UNVERIFIED", "설정 contextColumn이 없어 근거를 읽을 수 없음");
  } else if (ctx.errors.length && !ctx.value) {
    add("BROKEN", `맥락 오류: ${ctx.errors.join("; ")}`);
  } else {
    const db = strings(ctx.value?.db);
    const cedRefs = strings(ctx.value?.ced);
    // An empty CED folder says nothing about the references: not broken, just unchecked.
    const ced = input.ced && input.ced.notes.length > 0 ? input.ced : undefined;
    if (!ced) {
      for (const e of ctx.errors) add("BROKEN", `맥락 오류: ${e}`);
      if (db.length + cedRefs.length > 0) add("UNVERIFIED", "CED 노트가 없어 참조를 확인하지 못함");
    } else {
      for (const f of checkRefs([{ name: input.name, fields: input.fields }], input.contextColumn, ced)) {
        if (BROKEN.has(f.kind)) add("BROKEN", `${REFS_BROKEN_LABEL[f.kind]}${f.ref ? ` "${f.ref}"` : ""}: ${f.detail}`);
        else add("UNVERIFIED", `${f.ref ? `"${f.ref}" ` : ""}${f.detail}`);
      }
      stale(input, ctx.value?.reviewedAt, related(ced, db, cedRefs), add);
    }
    const reqs = requirementsOf(ctx.value);
    if (reqs.length > 0 && !input.rules) add("UNVERIFIED", "맥락 requirements가 있지만 설정 rules(규칙 탭)가 없어 확인하지 못함");
    for (const l of input.rules ? reqs.map((r) => linkStatus(input.rules!, r)) : []) {
      if (l.state === "missing" || l.state === "ahead") add("BROKEN", linkText(l));
      else if (l.state === "meaning") add("STALE", `${linkText(l)}: TC를 고치거나 '변경 없음' 검토(review)`);
      else if (l.state === "pending" || l.state === "unsynced") add("UNVERIFIED", linkText(l));
    }
    if (db.length + cedRefs.length + reqs.length === 0) add("UNVERIFIED", "맥락에 db·ced·requirements 근거 없음");
  }

  const states = new Set(reasons.map((r) => r.state));
  return { state: HEALTH_ORDER.find((s) => states.has(s as HealthReason["state"])) ?? "VALID", reasons };
}

/** CED notes a TC depends on: the ones it names, and the ones listing a column it names. */
function related(index: CedIndex, db: string[], cedRefs: string[]): CedNote[] {
  const out = new Set<CedNote>();
  for (const ref of cedRefs) for (const n of findNotes(index, ref)) out.add(n);
  for (const n of index.notes) if (n.appearsIn.some((c) => db.includes(c))) out.add(n);
  return [...out];
}

function stale(input: HealthInput, reviewedAt: unknown, notes: CedNote[], add: (s: HealthReason["state"], d: string) => void): void {
  const dated = notes.filter((n) => !Number.isNaN(Date.parse(n.updated)));
  if (dated.length === 0) return;
  const revAt = input.lastRevisionAt ? Date.parse(input.lastRevisionAt) : NaN;
  const reviewed = typeof reviewedAt === "string" ? reviewedUntil(reviewedAt) : NaN;
  const basis = Math.max(Number.isNaN(revAt) ? -Infinity : revAt, Number.isNaN(reviewed) ? -Infinity : reviewed);
  if (basis === -Infinity) {
    add("UNVERIFIED", "이력·reviewedAt 없음: CED 변경 이후인지 비교할 수 없음 (sync --apply 후 기록)");
    return;
  }
  for (const n of dated) {
    if (Date.parse(n.updated) > basis) add("STALE", `CED ${n.file} 갱신(${n.updated})이 TC 기준 시점(${new Date(basis).toISOString()})보다 늦음: 재검토 후 TC 수정 또는 맥락 reviewedAt`);
  }
}

/** Count of TCs per state, in HEALTH_ORDER. */
export function summarize(healths: Health[]): Array<[HealthState, number]> {
  return HEALTH_ORDER.map((s) => [s, healths.filter((h) => h.state === s).length]);
}

/** Human-readable line for one merge conflict, keyed by TC id. */
export function conflictText(c: { kind: string; field?: string }): string {
  if (c.kind === "field") return `충돌: "${c.field}" 칸을 JSON과 시트에서 다르게 수정`;
  return c.kind === "deleted-in-sheet-edited-in-json" ? "충돌: 시트에서 삭제, JSON에서 수정" : "충돌: JSON에서 삭제, 시트에서 수정";
}
