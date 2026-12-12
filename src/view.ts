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
}

/** A missing file means nothing hidden. */
export async function readView(dataDir: string): Promise<ViewSettings> {
  let raw: unknown;
  try {
    raw = parseJson(await readFile(join(dataDir, VIEW_FILE), "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { hiddenColumns: [] };
    throw new Error(`${VIEW_FILE}을 읽지 못함 (${(e as Error).message})`);
  }
  const o = raw as { schemaVersion?: unknown; hiddenColumns?: unknown };
  if (typeof o !== "object" || o === null || o.schemaVersion !== VIEW_SCHEMA || !Array.isArray(o.hiddenColumns) || !o.hiddenColumns.every((c) => typeof c === "string" && c.trim() !== "")) {
    throw new Error(`${VIEW_FILE}: {"schemaVersion": ${VIEW_SCHEMA}, "hiddenColumns": ["열 이름", ...]} 형식이어야 함`);
  }
  return { hiddenColumns: [...new Set(o.hiddenColumns as string[])] };
}

/** Hide or show one column; returns the new list. Order follows when each column was hidden. */
export async function setHidden(dataDir: string, column: string, hidden: boolean): Promise<ViewSettings> {
  const cur = (await readView(dataDir)).hiddenColumns.filter((c) => c !== column);
  const next = hidden ? [...cur, column] : cur;
  await mkdir(dataDir, { recursive: true });
  await atomicWrite(join(dataDir, VIEW_FILE), JSON.stringify({ schemaVersion: VIEW_SCHEMA, hiddenColumns: next }, null, 2) + "\n");
  return { hiddenColumns: next };
}
