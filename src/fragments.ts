/**
 * Shared step fragments referenced from cells as @id (one level only).
 * Expansion is for reading; the stored cell keeps the reference.
 */
// Unicode ids (Korean included). "@" glued to a preceding letter, as in an email address, is not a reference.
const REF = /(?<![\p{L}\p{N}_])@([\p{L}\p{N}_][\p{L}\p{N}_:.-]*)/gu;

export type Fragments = Map<string, string>;

export function findRefs(text: string): string[] {
  return [...text.matchAll(REF)].map((m) => m[1] ?? "");
}

export function checkFragments(fragments: Fragments): string[] {
  const issues: string[] = [];
  for (const [id, text] of fragments) {
    for (const ref of findRefs(text)) {
      if (fragments.has(ref)) issues.push(`조각 "${id}"가 다른 조각 "@${ref}"를 참조함(1단계만 허용)`);
    }
  }
  return issues;
}

export function expand(text: string, fragments: Fragments): { text: string; unknown: string[] } {
  const unknown: string[] = [];
  const out = text.replace(REF, (whole, ref: string) => {
    const body = fragments.get(ref);
    if (body === undefined) {
      unknown.push(ref);
      return whole;
    }
    return body;
  });
  return { text: out, unknown };
}

/** Fragment sheet: first column is the id, second is the text. Header row is skipped. */
export function parseFragmentTable(values: string[][]): { fragments: Fragments; issues: string[] } {
  const fragments: Fragments = new Map();
  const issues: string[] = [];
  values.slice(1).forEach((cells, i) => {
    const id = (cells[0] ?? "").trim().replace(/^@/, "");
    if (id === "") return;
    if (fragments.has(id)) issues.push(`조각 ${i + 2}행: 중복 id "${id}"`);
    else fragments.set(id, cells[1] ?? "");
  });
  return { fragments, issues };
}
