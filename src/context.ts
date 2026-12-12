/**
 * The context column holds a JSON object per TestCase, e.g.
 *   {"db": ["users.balance"], "ced": ["balance"], "memo": "잔액 합산 기준"}
 * - db:  "table.column" list; matches CED notes' appearsIn
 * - ced: CED key note names
 * - status: "active" | "deprecated"; a person marks a TC whose target is gone (Health DEPRECATED)
 * - reviewedAt: "YYYY-MM-DD" a person checked the TC after a CED change without editing it (clears Health STALE)
 * - requirements: [{"id": "LOCK-01", "rev": 3, "by": "name", "at": "YYYY-MM-DD"}] rules (rule tab) the TC follows,
 *   with the rule version a person last checked the TC against (see rules.ts)
 * Other keys are free-form. An empty cell means no context.
 */
export interface TcContext {
  db?: string[];
  ced?: string[];
  status?: string;
  reviewedAt?: string;
  requirements?: Requirement[];
  [key: string]: unknown;
}

/** A link from a TC to one rule, with the rule version (revision) the TC was last checked against. */
export interface Requirement {
  id: string;
  rev: number;
  /** Who checked (Git user.name). */
  by?: string;
  /** When (YYYY-MM-DD). */
  at?: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function requirementErrors(v: unknown): string[] {
  if (!Array.isArray(v)) return ['"requirements"는 [{"id", "rev"}, …] 배열이어야 함'];
  const errors: string[] = [];
  const seen = new Set<string>();
  v.forEach((r: unknown, i) => {
    const where = `"requirements"[${i}]`;
    if (typeof r !== "object" || r === null || Array.isArray(r)) return void errors.push(`${where}는 {"id", "rev", "by", "at"} 객체여야 함`);
    const o = r as Record<string, unknown>;
    if (typeof o.id !== "string" || o.id.trim() === "") errors.push(`${where}.id는 규칙 ID 문자열이어야 함`);
    else if (seen.has(o.id)) errors.push(`${where}: 규칙 "${o.id}"가 두 번 있음`);
    else seen.add(o.id);
    if (typeof o.rev !== "number" || !Number.isInteger(o.rev) || o.rev < 1) errors.push(`${where}.rev는 검토한 규칙 버전(1 이상 정수)이어야 함`);
    if (o.by !== undefined && typeof o.by !== "string") errors.push(`${where}.by는 문자열이어야 함`);
    if (o.at !== undefined && (typeof o.at !== "string" || !DATE.test(o.at) || Number.isNaN(Date.parse(o.at)))) errors.push(`${where}.at은 YYYY-MM-DD 날짜여야 함`);
  });
  return errors;
}

/** Well-formed requirement links of a context; malformed entries are left out (parseContext reports them). */
export function requirementsOf(ctx: TcContext | undefined): Requirement[] {
  if (!Array.isArray(ctx?.requirements)) return [];
  return ctx.requirements.filter((r): r is Requirement => typeof r === "object" && r !== null && typeof r.id === "string" && r.id.trim() !== "" && Number.isInteger(r.rev) && r.rev >= 1);
}

export const CONTEXT_STATUSES = ["active", "deprecated"];

export function parseContext(cell: string): { value?: TcContext; errors: string[] } {
  const text = cell.trim();
  if (text === "") return { errors: [] };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { errors: [`JSON이 아님 (${(e as Error).message})`] };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return { errors: ["JSON 객체 {…}여야 함"] };
  const value = data as TcContext;
  const errors: string[] = [];
  for (const key of ["db", "ced"] as const) {
    const v = value[key];
    if (v !== undefined && (!Array.isArray(v) || v.some((x) => typeof x !== "string"))) errors.push(`"${key}"는 문자열 배열이어야 함`);
  }
  if (value.status !== undefined && !CONTEXT_STATUSES.includes(value.status as string)) errors.push(`"status"는 ${CONTEXT_STATUSES.map((x) => `"${x}"`).join(" 또는 ")}이어야 함`);
  if (value.reviewedAt !== undefined && (typeof value.reviewedAt !== "string" || !DATE.test(value.reviewedAt) || Number.isNaN(Date.parse(value.reviewedAt)))) {
    errors.push(`"reviewedAt"은 YYYY-MM-DD 날짜여야 함`);
  }
  if (value.requirements !== undefined) errors.push(...requirementErrors(value.requirements));
  if (Array.isArray(value.db)) {
    for (const ref of value.db) if (!/^[^.\s]+\.[^.\s]+$/.test(ref)) errors.push(`"db" 값 "${ref}"는 테이블.컬럼 형식이어야 함`);
  }
  return { value, errors };
}

/** A person marked the TC as no longer a test target (context "status": "deprecated"). */
export function isDeprecated(cell: string): boolean {
  return parseContext(cell).value?.status === "deprecated";
}
