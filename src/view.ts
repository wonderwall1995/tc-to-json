import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { atomicWrite, parseJson } from "./store.ts";

/**
 * Dashboard display settings of one Suite, in <Suite dataDir>/view.json (committed with the TC JSON).
 * Display only: hidden columns stay in the JSON, the sheet and every sync.
 */
export const VIEW_FILE = "view.json";
const VIEW_SCHEMA = 1;

export interface ViewSettings {
  hiddenColumns: string[];
  hiddenRows?: string[];
  rowOrder?: string[];
  hiddenRanges?: HiddenRange[];
}
export interface HiddenRange { id: string; axis: "columns" | "rows"; from: number; to: number; targets: string[] }

/** A missing file means nothing hidden. */
export async function readView(dataDir: string): Promise<ViewSettings> {
  let raw: unknown;
  try {
    raw = parseJson(await readFile(join(dataDir, VIEW_FILE), "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { hiddenColumns: [] };
    throw new Error(`${VIEW_FILE}을 읽지 못함 (${(e as Error).message})`);
  }
  const o = raw as { schemaVersion?: unknown; hiddenColumns?: unknown; hiddenRows?: unknown; hiddenRanges?: unknown; rowOrder?: unknown };
  if (typeof o !== "object" || o === null || o.schemaVersion !== VIEW_SCHEMA || !Array.isArray(o.hiddenColumns) || !o.hiddenColumns.every((c) => typeof c === "string" && c.trim() !== "")) {
    throw new Error(`${VIEW_FILE}: {"schemaVersion": ${VIEW_SCHEMA}, "hiddenColumns": ["열 이름", ...]} 형식이어야 함`);
  }
  if (o.hiddenRows !== undefined && (!Array.isArray(o.hiddenRows) || !o.hiddenRows.every((id) => typeof id === "string" && id.trim() !== ""))) throw new Error(`${VIEW_FILE}: hiddenRows는 ID 문자열 배열이어야 함`);
  if (o.rowOrder !== undefined && (!Array.isArray(o.rowOrder) || !o.rowOrder.every((id) => typeof id === "string" && id.trim() !== ""))) throw new Error(`${VIEW_FILE}: rowOrder는 ID 문자열 배열이어야 함`);
  if (o.hiddenRanges !== undefined && (!Array.isArray(o.hiddenRanges) || !o.hiddenRanges.every((r: HiddenRange) => r && typeof r.id === "string" && (r.axis === "columns" || r.axis === "rows") && Number.isInteger(r.from) && Number.isInteger(r.to) && r.from >= 1 && r.to >= r.from && Array.isArray(r.targets) && r.targets.every((v) => typeof v === "string" && v.trim() !== "")))) throw new Error(`${VIEW_FILE}: hiddenRanges 형식 오류`);
  return { hiddenColumns: [...new Set(o.hiddenColumns as string[])], ...(o.hiddenRows === undefined ? {} : { hiddenRows: [...new Set(o.hiddenRows as string[])] }), ...(o.hiddenRanges === undefined ? {} : { hiddenRanges: o.hiddenRanges as HiddenRange[] }), ...(o.rowOrder === undefined ? {} : { rowOrder: [...new Set(o.rowOrder as string[])] }) };
}

export async function writeRanges(dataDir: string, hiddenRanges: HiddenRange[]): Promise<ViewSettings> {
  const result = { ...await readView(dataDir), hiddenRanges };
  await mkdir(dataDir, { recursive: true });
  await atomicWrite(join(dataDir, VIEW_FILE), JSON.stringify({ schemaVersion: VIEW_SCHEMA, ...result }, null, 2) + "\n");
  return result;
}

export async function writeRowOrder(dataDir: string, rowOrder: string[]): Promise<void> {
  const view = await readView(dataDir);
  await mkdir(dataDir, { recursive: true });
  await atomicWrite(join(dataDir, VIEW_FILE), JSON.stringify({ schemaVersion: VIEW_SCHEMA, ...view, rowOrder }, null, 2) + "\n");
}

/** Hide or show one column; returns the new list. Order follows when each column was hidden. */
export async function setHidden(dataDir: string, column: string, hidden: boolean): Promise<ViewSettings> {
  const view = await readView(dataDir);
  const cur = view.hiddenColumns.filter((c) => c !== column);
  const next = hidden ? [...cur, column] : cur;
  await mkdir(dataDir, { recursive: true });
  const result = { ...view, hiddenColumns: next };
  if (!hidden && result.hiddenRanges) {
    result.hiddenRanges = result.hiddenRanges.map((r) => r.axis === "columns" ? { ...r, targets: r.targets.filter((c) => c !== column) } : r).filter((r) => r.targets.length > 0);
  }
  await atomicWrite(join(dataDir, VIEW_FILE), JSON.stringify({ schemaVersion: VIEW_SCHEMA, ...result }, null, 2) + "\n");
  return result;
}

export async function setRowHidden(dataDir: string, id: string, hidden: boolean): Promise<ViewSettings> {
  const view = await readView(dataDir);
  const rows = (view.hiddenRows ?? []).filter((r) => r !== id);
  const result = { ...view, hiddenRows: hidden ? [...rows, id] : rows };
  await mkdir(dataDir, { recursive: true });
  await atomicWrite(join(dataDir, VIEW_FILE), JSON.stringify({ schemaVersion: VIEW_SCHEMA, ...result }, null, 2) + "\n");
  return result;
}
