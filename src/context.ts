/**
 * The context column holds a JSON object per TestCase, e.g.
 *   {"db": ["users.balance"], "ced": ["balance"], "memo": "잔액 합산 기준"}
 * - db:  "table.column" list; matches CED notes' appearsIn
 * - ced: CED key note names
 * Other keys are free-form. An empty cell means no context.
 */
export interface TcContext {
  db?: string[];
  ced?: string[];
  [key: string]: unknown;
}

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
  if (Array.isArray(value.db)) {
    for (const ref of value.db) if (!/^[^.\s]+\.[^.\s]+$/.test(ref)) errors.push(`"db" 값 "${ref}"는 테이블.컬럼 형식이어야 함`);
  }
  return { value, errors };
}
