import type { Side } from "./merge.ts";
import { fieldValue } from "./model.ts";

/** A cell may hold several axis values separated by commas or new lines. */
export function axisValues(cell: string): string[] {
  return cell
    .split(/[,\n]/)
    .map((v) => v.trim())
    .filter((v) => v !== "");
}

export interface Coverage {
  axisA: string;
  axisB: string;
  valuesA: string[];
  valuesB: string[];
  /** counts[a][b] = number of TestCases at that intersection. */
  counts: Record<string, Record<string, string[]>>;
  /** Intersections of observed values with no TestCase: candidates, not orders. */
  gaps: Array<[string, string]>;
  missingAxis: string[];
}

/**
 * "Read in 3D": cut the flat rows along two axis columns.
 * Explicit value lists may be given to find gaps for values no row uses yet.
 */
export function coverage(records: Side, axisA: string, axisB: string, valuesA?: string[], valuesB?: string[]): Coverage {
  const seenA = new Set(valuesA ?? []);
  const seenB = new Set(valuesB ?? []);
  const pairs: Array<[string, string, string]> = [];
  const missingAxis: string[] = [];

  for (const [id, fields] of records) {
    const as = axisValues(fieldValue(fields, axisA));
    const bs = axisValues(fieldValue(fields, axisB));
    if (as.length === 0 || bs.length === 0) {
      missingAxis.push(id);
      continue;
    }
    for (const a of as) for (const b of bs) pairs.push([a, b, id]);
    if (!valuesA) as.forEach((a) => seenA.add(a));
    if (!valuesB) bs.forEach((b) => seenB.add(b));
  }

  const va = [...seenA].sort();
  const vb = [...seenB].sort();
  const counts: Coverage["counts"] = {};
  for (const a of va) {
    counts[a] = {};
    for (const b of vb) counts[a][b] = [];
  }
  for (const [a, b, id] of pairs) counts[a]?.[b]?.push(id);

  const gaps: Array<[string, string]> = [];
  for (const a of va) for (const b of vb) if ((counts[a]?.[b]?.length ?? 0) === 0) gaps.push([a, b]);
  return { axisA, axisB, valuesA: va, valuesB: vb, counts, gaps, missingAxis };
}
