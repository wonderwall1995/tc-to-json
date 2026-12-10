import { clearGuardOf, deleteGuardOf, executionColumnsOf, type Config, type Source } from "./config.ts";
import { HistoryStore, type Revision } from "./history.ts";
import { parseContext } from "./context.ts";
import { checkFragments, parseFragmentTable, type Fragments } from "./fragments.ts";
import { merge3, type MergeResult, type Side } from "./merge.ts";
import { createHash } from "node:crypto";
import { canonicalize, fieldValue, hashFields, type Fields } from "./model.ts";
import type { CellWrite, TableProvider } from "./provider.ts";
import type { JsonStore } from "./store.ts";
import { parseTable, recordToCells, unknownColumns, type SheetRow } from "./table.ts";

export interface Plan {
  headers: string[];
  sheetRows: Map<string, SheetRow>;
  merge: MergeResult;
  /** IDs left untouched on both sides because they cannot be written safely. */
  held: Map<string, string>;
  issues: string[];
  /** Reasons the plan must not be applied (e.g. unreadable JSON files that would look deleted). */
  blockers: string[];
  /** Every TestCase ID seen on either side, for cross-source duplicate checks. */
  ids: Set<string>;
  /** JSON side as read for this plan (held records included). */
  local: Side;
  /** Local JSON + base when planned; apply refuses if either changed since. */
  fingerprint: string;
  /** JSON deletions this plan would make, and whether they exceed the guard and need a confirmed count. */
  deletes: { count: number; limit: number; needsConfirm: boolean };
  /** Filled cells this plan would empty (execution columns and renamed columns excluded), and whether they exceed clearGuard. */
  clears: { count: number; limit: number; needsConfirm: boolean; cells: ClearedCell[] };
}

/** A filled cell that apply would empty: in the sheet (from JSON) or in a JSON file (from the sheet). */
export interface ClearedCell {
  id: string;
  field: string;
  side: "sheet" | "json";
  before: string;
}

export interface ApplyOptions {
  /** Confirms a guarded mass delete: must equal the planned deletion count. */
  allowDeletes?: number;
  /** Confirms a guarded mass clear: must equal the planned cleared-cell count. */
  allowClears?: number;
}

export class SheetChangedError extends Error {}
export class SyncBlockedError extends Error {}
/** More JSON deletions than the guard allows, without a matching confirmed count. */
export class MassDeleteError extends Error {}
/** More filled cells emptied than clearGuard allows, without a matching confirmed count. */
export class MassClearError extends Error {}
/** JSON files or the base changed after the plan was made: applying it could undo those edits. */
export class LocalChangedError extends Error {}

/** Content of the local side (JSON files, unreadable names, base) as one hash. */
export async function localFingerprint(store: JsonStore): Promise<string> {
  const local = await store.readAll();
  const base = await store.readBase();
  const side = (m: Side) => [...m].sort(([a], [b]) => a.localeCompare(b)).map(([id, f]) => [id, canonicalize(f)]);
  return createHash("sha256").update(JSON.stringify([side(local.records), [...local.unreadable].sort(), side(base)])).digest("hex");
}

/** Read both sides and compute what a sync would change. Writes nothing. */
export async function planSync(cfg: Config, src: Source, provider: TableProvider, store: JsonStore): Promise<Plan> {
  const table = parseTable(await provider.read(src.sheet), cfg.idColumn, cfg.headerRow);
  const issues = [...table.issues.map((i) => `시트: ${i}`)];
  if (!table.headers.includes(cfg.idColumn)) throw new Error(issues.join("\n"));

  const fingerprint = await localFingerprint(store);
  const local = await store.readAll();
  issues.push(...local.issues.map((i) => `JSON: ${i}`));
  const base = await store.readBase();
  const held = new Map<string, string>();

  const json: Side = new Map();
  for (const [id, fields] of local.records) {
    const idCell = fieldValue(fields, cfg.idColumn);
    if (idCell !== "" && idCell !== id) {
      held.set(id, `JSON의 "${cfg.idColumn}" 값 "${idCell}"이 id와 다름`);
      continue;
    }
    json.set(id, { ...fields, [cfg.idColumn]: id });
  }
  const sheet: Side = new Map([...table.rows].map(([id, row]) => [id, row.record.fields]));
  // A held JSON record must not look deleted: hide it from all three sides.
  for (const id of held.keys()) {
    sheet.delete(id);
    base.delete(id);
  }

  const merge = merge3(base, json, sheet);
  for (const rec of [...merge.sheetUpdate, ...merge.sheetAdd]) {
    const unknown = unknownColumns(table.headers, rec.fields);
    if (unknown.length > 0) held.set(rec.id, `시트에 없는 열: ${unknown.join(", ")}`);
  }
  if (held.size > 0) {
    const fullBase = await store.readBase();
    const drop = <T extends { id: string }>(xs: T[]) => xs.filter((x) => !held.has(x.id));
    merge.sheetUpdate = drop(merge.sheetUpdate);
    merge.sheetAdd = drop(merge.sheetAdd);
    merge.jsonWrite = drop(merge.jsonWrite);
    merge.jsonDelete = merge.jsonDelete.filter((id) => !held.has(id));
    for (const id of held.keys()) {
      const b = fullBase.get(id);
      if (b) merge.nextBase.set(id, b);
      else merge.nextBase.delete(id);
    }
  }

  // Context cells are checked but never block a sync: the sheet is where people type them.
  if (cfg.contextColumn) {
    const found = new Set<string>();
    for (const [where, side] of [["시트", sheet], ["JSON", json]] as const) {
      for (const [id, fields] of side) {
        for (const err of parseContext(fieldValue(fields, cfg.contextColumn)).errors) found.add(`맥락 ${id}(${where}): ${err}`);
      }
    }
    issues.push(...[...found].sort());
  }

  const blockers = local.unreadable.map((n) => `JSON 파일 ${n}을 읽지 못함: 고치기 전에는 반영하지 않음(삭제로 오인 방지)`);
  const ids = new Set([...table.rows.keys(), ...local.records.keys()]);
  const limit = deleteGuardOf(cfg);
  const deletes = { count: merge.jsonDelete.length, limit, needsConfirm: merge.jsonDelete.length > limit };
  const cells = clearedCells(cfg, table.headers, table.rows, local.records, merge);
  const clearLimit = clearGuardOf(cfg);
  const clears = { count: cells.length, limit: clearLimit, needsConfirm: cells.length > clearLimit, cells };
  return { headers: table.headers, sheetRows: table.rows, merge, held, issues, blockers, ids, local: local.records, fingerprint, deletes, clears };
}

/**
 * Filled cells the merge would leave empty. A value that reappears under a field
 * the record did not have before (a renamed column) moved; it was not cleared.
 * Execution columns are reset on purpose between runs and are not counted.
 */
export function clearedCells(cfg: Config, headers: string[], sheetRows: Map<string, SheetRow>, local: Side, merge: MergeResult): ClearedCell[] {
  const skip = new Set([cfg.idColumn, ...executionColumnsOf(cfg)]);
  const out: ClearedCell[] = [];
  const scan = (id: string, side: ClearedCell["side"], before: Fields, after: Fields) => {
    const moved = new Set(Object.keys(after).filter((k) => fieldValue(before, k) === "" && fieldValue(after, k) !== "").map((k) => after[k]));
    for (const field of Object.keys(before)) {
      const was = fieldValue(before, field);
      if (skip.has(field) || was === "" || fieldValue(after, field) !== "" || moved.has(was)) continue;
      out.push({ id, field, side, before: was });
    }
  };
  for (const rec of merge.sheetUpdate) {
    const row = sheetRows.get(rec.id);
    if (row) scan(rec.id, "sheet", row.record.fields, rec.fields);
  }
  for (const rec of merge.jsonWrite) {
    const was = local.get(rec.id);
    if (was) scan(rec.id, "json", was, onlyHeaders(headers, rec.fields));
  }
  return out;
}

/**
 * Read the shared fragment tab (in the default spreadsheet). Optional:
 * a missing tab is a notice, not a reason to stop syncing TestCases.
 */
export async function readFragments(cfg: Config, provider: TableProvider): Promise<{ fragments?: Fragments; issues: string[] }> {
  if (!cfg.fragmentSheet) return { issues: [] };
  let raw: string[][];
  try {
    raw = await provider.read(cfg.fragmentSheet);
  } catch (e) {
    return { issues: [`조각: "${cfg.fragmentSheet}" 탭을 읽지 못해 건너뜀 (${(e as Error).message})`] };
  }
  const parsed = parseFragmentTable(raw);
  return { fragments: parsed.fragments, issues: [...parsed.issues, ...checkFragments(parsed.fragments)].map((i) => `조각: ${i}`) };
}

/** IDs that appear in more than one source, with the sources that hold them. */
export function duplicateIds(perSource: Array<[string, Set<string>]>): Map<string, string[]> {
  const where = new Map<string, string[]>();
  for (const [label, ids] of perSource) for (const id of ids) where.set(id, [...(where.get(id) ?? []), label]);
  return new Map([...where].filter(([, labels]) => labels.length > 1));
}

/**
 * Apply a plan. The sheet is read again first; if any row the plan touches
 * changed in the meantime, nothing is written and the sync must be planned again.
 */
export async function applySync(cfg: Config, src: Source, provider: TableProvider, store: JsonStore, plan: Plan, opts: ApplyOptions = {}): Promise<Revision[]> {
  if (plan.blockers.length > 0) throw new SyncBlockedError(plan.blockers.join("\n"));
  if (plan.deletes.needsConfirm && opts.allowDeletes !== plan.deletes.count) {
    throw new MassDeleteError(
      `JSON ${plan.deletes.count}개 삭제 예정(기준 ${plan.deletes.limit}개 초과): 시트에서 행을 지운 게 맞으면 삭제 개수 ${plan.deletes.count}를 확인값으로 주세요` +
        (opts.allowDeletes === undefined ? "" : ` (받은 값 ${opts.allowDeletes})`),
    );
  }
  if (plan.clears.needsConfirm && opts.allowClears !== plan.clears.count) {
    throw new MassClearError(
      `채워진 칸 ${plan.clears.count}개를 비울 예정(기준 ${plan.clears.limit}개 초과): 의도한 게 맞으면 비우기 개수 ${plan.clears.count}를 확인값으로 주세요` +
        (opts.allowClears === undefined ? "" : ` (받은 값 ${opts.allowClears})`),
    );
  }
  if ((await localFingerprint(store)) !== plan.fingerprint) throw new LocalChangedError("계획 이후 JSON 파일이나 동기화 기준이 바뀜");
  const now = parseTable(await provider.read(src.sheet), cfg.idColumn, cfg.headerRow);
  if (now.headers.join("\u0000") !== plan.headers.join("\u0000")) throw new SheetChangedError("시트 헤더가 계획 이후 바뀜");

  const cells: CellWrite[] = [];
  for (const rec of plan.merge.sheetUpdate) {
    const before = plan.sheetRows.get(rec.id);
    const current = now.rows.get(rec.id);
    if (!before || !current || current.rowNumber !== before.rowNumber || hashFields(current.record.fields) !== hashFields(before.record.fields)) {
      throw new SheetChangedError(`행 "${rec.id}"이 계획 이후 바뀜`);
    }
    plan.headers.forEach((h, col) => {
      if (h === "") return;
      const value = fieldValue(rec.fields, h);
      if (value !== fieldValue(current.record.fields, h)) cells.push({ row: current.rowNumber, col, value });
    });
  }
  for (const rec of plan.merge.sheetAdd) {
    if (now.rows.has(rec.id)) throw new SheetChangedError(`행 "${rec.id}"이 계획 이후 시트에 생김`);
  }
  const appends = plan.merge.sheetAdd.map((rec) => recordToCells(plan.headers, rec.fields));

  if (cells.length > 0 || appends.length > 0) await provider.write(src.sheet, cells, appends);
  // If anything below fails, base stays old and the next sync converges from the sheet.
  for (const rec of plan.merge.jsonWrite) await store.write(rec.id, onlyHeaders(plan.headers, rec.fields));
  for (const id of plan.merge.jsonDelete) await store.delete(id);

  await store.writeBase(plan.merge.nextBase);
  return new HistoryStore(src.dataDir).record(plan.merge.nextBase, executionColumnsOf(cfg), changedBy(plan));
}

/** Which side brought each applied change. */
function changedBy(plan: Plan): Map<string, "json" | "sheet" | "both"> {
  const out = new Map<string, "json" | "sheet" | "both">();
  for (const r of [...plan.merge.sheetUpdate, ...plan.merge.sheetAdd]) out.set(r.id, "json");
  for (const r of plan.merge.jsonWrite) out.set(r.id, out.has(r.id) ? "both" : "sheet");
  return out;
}

/** JSON written from the sheet carries every column, in sheet order. */
function onlyHeaders(headers: string[], fields: Fields): Fields {
  const out: Fields = {};
  for (const h of headers) if (h !== "") out[h] = fieldValue(fields, h);
  return out;
}
