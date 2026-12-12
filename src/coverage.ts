import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Side } from "./merge.ts";
import { fieldValue } from "./model.ts";
import { atomicWrite, parseJson } from "./store.ts";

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
  /** Intersections with no live TestCase and no not-applicable declaration: candidates, not orders. */
  gaps: Array<[string, string]>;
  missingAxis: string[];
  /** Every intersection, classified. Row-major in valuesA × valuesB order. */
  cells: CoverageCell[];
  /** TCs left out of the counts because they are DEPRECATED. */
  deprecated: string[];
  /** Declarations for these two axes that name a value no TC uses (kept, but nothing to mark). */
  unusedDeclarations: NotApplicable[];
}

/**
 * covered: at least one live TC. not-applicable: empty and declared so by a person.
 * gap: empty and undeclared, a missing candidate (also when only DEPRECATED TCs are there).
 */
export type CellKind = "covered" | "not-applicable" | "gap";

export interface CoverageCell {
  a: string;
  b: string;
  kind: CellKind;
  tcs: string[];
  /** DEPRECATED TCs at this intersection (not counted). */
  deprecated: string[];
  /** The not-applicable declaration for this cell, if any (also kept when the cell is covered: the declaration is then out of date). */
  notApplicable?: NotApplicable;
}

/** A person's statement that one axis intersection is not a test target. Order of the axes does not matter. */
export interface NotApplicable {
  axes: [string, string];
  cell: [string, string];
  reason: string;
}

export interface CoverageOptions {
  /** TC names to leave out of the counts (DEPRECATED). */
  deprecated?: Set<string>;
  notApplicable?: NotApplicable[];
}

/** The declaration for value a of axisA × value b of axisB, whichever way round it was written. */
export function findNotApplicable(list: NotApplicable[], axisA: string, axisB: string, a: string, b: string): NotApplicable | undefined {
  return list.find(
    (n) => (n.axes[0] === axisA && n.axes[1] === axisB && n.cell[0] === a && n.cell[1] === b) || (n.axes[0] === axisB && n.axes[1] === axisA && n.cell[0] === b && n.cell[1] === a),
  );
}

/**
 * "Read in 3D": cut the flat rows along two axis columns.
 * Explicit value lists may be given to find gaps for values no row uses yet.
 */
export function coverage(records: Side, axisA: string, axisB: string, valuesA?: string[], valuesB?: string[], opts: CoverageOptions = {}): Coverage {
  const seenA = new Set(valuesA ?? []);
  const seenB = new Set(valuesB ?? []);
  const pairs: Array<[string, string, string]> = [];
  const dropped: Array<[string, string, string]> = [];
  const missingAxis: string[] = [];
  const deprecated: string[] = [];

  for (const [id, fields] of records) {
    const as = axisValues(fieldValue(fields, axisA));
    const bs = axisValues(fieldValue(fields, axisB));
    if (as.length === 0 || bs.length === 0) {
      missingAxis.push(id);
      continue;
    }
    const gone = opts.deprecated?.has(id) ?? false;
    if (gone) deprecated.push(id);
    for (const a of as) for (const b of bs) (gone ? dropped : pairs).push([a, b, id]);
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

  const old: Record<string, Record<string, string[]>> = {};
  for (const [a, b, id] of dropped) ((old[a] ??= {})[b] ??= []).push(id);

  const na = opts.notApplicable ?? [];
  const cells: CoverageCell[] = [];
  const gaps: Array<[string, string]> = [];
  for (const a of va) {
    for (const b of vb) {
      const tcs = counts[a]?.[b] ?? [];
      const decl = findNotApplicable(na, axisA, axisB, a, b);
      const kind: CellKind = tcs.length > 0 ? "covered" : decl ? "not-applicable" : "gap";
      if (kind === "gap") gaps.push([a, b]);
      cells.push({ a, b, kind, tcs, deprecated: old[a]?.[b] ?? [], ...(decl ? { notApplicable: decl } : {}) });
    }
  }
  const sa = new Set(va);
  const sb = new Set(vb);
  const unusedDeclarations = na.filter(
    (n) => (n.axes[0] === axisA && n.axes[1] === axisB && !(sa.has(n.cell[0]) && sb.has(n.cell[1]))) || (n.axes[0] === axisB && n.axes[1] === axisA && !(sb.has(n.cell[0]) && sa.has(n.cell[1]))),
  );
  return { axisA, axisB, valuesA: va, valuesB: vb, counts, gaps, missingAxis, cells, deprecated, unusedDeclarations };
}

export const COVERAGE_FILE = "coverage.json";
const COVERAGE_SCHEMA = 1;

/** Not-applicable declarations in <dataDir>/coverage.json (committed with the TC JSON). A missing file means none. */
export async function readNotApplicable(dataDir: string): Promise<NotApplicable[]> {
  let raw: unknown;
  try {
    raw = parseJson(await readFile(join(dataDir, COVERAGE_FILE), "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error(`${COVERAGE_FILE}을 읽지 못함 (${(e as Error).message})`);
  }
  const o = raw as { schemaVersion?: unknown; notApplicable?: unknown };
  if (typeof o !== "object" || o === null || o.schemaVersion !== COVERAGE_SCHEMA || !Array.isArray(o.notApplicable)) {
    throw new Error(`${COVERAGE_FILE}: {"schemaVersion": ${COVERAGE_SCHEMA}, "notApplicable": [...]} 형식이어야 함`);
  }
  return o.notApplicable.map((n, i) => checkDeclaration(n, `${COVERAGE_FILE} notApplicable[${i}]`));
}

function pair(v: unknown): v is [string, string] {
  return Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "string" && x.trim() !== "");
}

export function checkDeclaration(n: unknown, where: string): NotApplicable {
  const d = n as Partial<NotApplicable>;
  if (typeof d !== "object" || d === null || !pair(d.axes) || !pair(d.cell)) throw new Error(`${where}: axes·cell은 비어 있지 않은 문자열 두 개`);
  if (d.axes[0] === d.axes[1]) throw new Error(`${where}: 두 축이 같음`);
  return { axes: [d.axes[0], d.axes[1]], cell: [d.cell[0], d.cell[1]], reason: typeof d.reason === "string" ? d.reason : "" };
}

/**
 * Declare (on) or withdraw (off) one cell as not applicable. A declaration for the same
 * cell, written either way round, is replaced, so a cell never holds two.
 */
export async function setNotApplicable(dataDir: string, decl: NotApplicable, on: boolean): Promise<NotApplicable[]> {
  const list = await readNotApplicable(dataDir);
  const existing = findNotApplicable(list, decl.axes[0], decl.axes[1], decl.cell[0], decl.cell[1]);
  const next = list.filter((n) => n !== existing);
  if (on) next.push(decl);
  await mkdir(dataDir, { recursive: true });
  await atomicWrite(join(dataDir, COVERAGE_FILE), JSON.stringify({ schemaVersion: COVERAGE_SCHEMA, notApplicable: next }, null, 2) + "\n");
  return next;
}
