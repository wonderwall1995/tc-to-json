import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Side } from "./merge.ts";
import { fieldValue, hashFields, SCHEMA_VERSION, type Fields } from "./model.ts";
import { JsonStore } from "./store.ts";

/**
 * One TC Revision. A new revision is made only when the definition
 * (every field except execution columns) changes, so filling in a result
 * never bumps the revision and a restore never rolls a result back.
 */
export interface Revision {
  schemaVersion: number;
  id: string;
  rev: number;
  at: string;
  /** sync: agreed state after a sync. restore: JSON set back to `from`. deleted: gone from both sides. */
  kind: "sync" | "restore" | "deleted";
  /** For sync: which side brought the change (json, sheet, both) or baseline for the first record. */
  via?: "json" | "sheet" | "both" | "baseline";
  from?: number;
  hash: string;
  fields: Fields;
}

export function definitionFields(fields: Fields, executionColumns: string[]): Fields {
  const out: Fields = {};
  for (const [k, v] of Object.entries(fields)) if (!executionColumns.includes(k) && v !== "") out[k] = v;
  return out;
}

/** Field names whose values differ between two definitions. */
export function changedFields(a: Fields, b: Fields): string[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => fieldValue(a, k) !== fieldValue(b, k)).sort();
}

/**
 * Restore History, kept apart from the merge Base: one append-only JSON Lines
 * file per TC in <dataDir>/history. Meant to be committed with the TC JSON.
 */
export class HistoryStore {
  readonly dir: string;

  constructor(dataDir: string) {
    this.dir = join(dataDir, "history");
  }

  path(id: string): string {
    return join(this.dir, `${JsonStore.fileName(id)}l`);
  }

  async read(id: string): Promise<Revision[]> {
    let text: string;
    try {
      text = await readFile(this.path(id), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw e;
    }
    return parseLines(text, this.path(id));
  }

  /** IDs with a history file. */
  async ids(): Promise<string[]> {
    let names: string[];
    try {
      names = await readdir(this.dir);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw e;
    }
    const out: string[] = [];
    for (const name of names.filter((n) => n.endsWith(".jsonl")).sort()) {
      const revs = parseLines(await readFile(join(this.dir, name), "utf8"), join(this.dir, name));
      const id = revs.at(-1)?.id;
      if (id !== undefined) out.push(id);
    }
    return out;
  }

  async append(entry: Omit<Revision, "schemaVersion" | "id" | "rev" | "at" | "hash">, id: string, at = new Date().toISOString()): Promise<Revision> {
    const prev = (await this.read(id)).at(-1);
    const rev: Revision = {
      schemaVersion: SCHEMA_VERSION,
      id,
      rev: (prev?.rev ?? 0) + 1,
      at,
      ...entry,
      hash: entry.kind === "deleted" ? "" : hashFields(entry.fields),
    };
    await mkdir(this.dir, { recursive: true });
    await appendFile(this.path(id), JSON.stringify(rev) + "\n", "utf8");
    return rev;
  }

  /**
   * Bring history up to the synced state: a revision for every TC whose definition
   * differs from its last revision, and a deleted mark for TCs no longer synced.
   * Compares against history itself, so a run that failed half-way is caught up next time.
   */
  async record(synced: Side, executionColumns: string[], via: Map<string, "json" | "sheet" | "both">): Promise<Revision[]> {
    const made: Revision[] = [];
    const at = new Date().toISOString();
    for (const [id, fields] of [...synced].sort(([a], [b]) => a.localeCompare(b))) {
      const def = definitionFields(fields, executionColumns);
      const last = (await this.read(id)).at(-1);
      if (last && last.kind !== "deleted" && last.hash === hashFields(def)) continue;
      made.push(await this.append({ kind: "sync", via: last ? (via.get(id) ?? "both") : "baseline", fields: def }, id, at));
    }
    for (const id of await this.ids()) {
      if (synced.has(id)) continue;
      const last = (await this.read(id)).at(-1);
      if (last && last.kind !== "deleted") made.push(await this.append({ kind: "deleted", fields: {} }, id, at));
    }
    return made;
  }
}

function parseLines(text: string, where: string): Revision[] {
  const out: Revision[] = [];
  text.split("\n").forEach((line, i) => {
    if (line.trim() === "") return;
    let data: unknown;
    try {
      data = JSON.parse(i === 0 && line.charCodeAt(0) === 0xfeff ? line.slice(1) : line);
    } catch (e) {
      throw new Error(`${where}:${i + 1}: 이력 줄을 읽지 못함 (${(e as Error).message})`);
    }
    const r = data as Partial<Revision>;
    if (r.schemaVersion !== SCHEMA_VERSION || typeof r.id !== "string" || typeof r.rev !== "number" || typeof r.fields !== "object" || r.fields === null) {
      throw new Error(`${where}:${i + 1}: 이력 형식이 아님(schemaVersion ${SCHEMA_VERSION}, id, rev, fields 필요)`);
    }
    out.push(r as Revision);
  });
  return out;
}

/**
 * JSON fields that put a TC's definition back to a revision.
 * Execution columns keep their current values; columns that the revision
 * did not have become empty.
 */
export function restoredFields(current: Fields | undefined, revision: Revision, executionColumns: string[]): Fields {
  const out: Fields = {};
  for (const k of new Set([...Object.keys(current ?? {}), ...Object.keys(revision.fields)])) {
    out[k] = executionColumns.includes(k) ? fieldValue(current, k) : fieldValue(revision.fields, k);
  }
  return out;
}

export interface RestorePlan {
  revision: Revision;
  current?: Fields;
  next: Fields;
  changed: string[];
}

/** What restoring `id` to revision `rev` would write to its JSON. Throws with a user-facing reason. */
export async function planRestore(store: JsonStore, history: HistoryStore, id: string, rev: number, executionColumns: string[]): Promise<RestorePlan> {
  const revisions = await history.read(id);
  const revision = revisions.find((r) => r.rev === rev);
  if (!revision) throw new Error(revisions.length === 0 ? `TC "${id}"의 이력 없음 (sync --apply 후 기록됨)` : `Revision "${rev}" 없음 (r1~r${revisions.at(-1)!.rev})`);
  if (revision.kind === "deleted") throw new Error(`r${rev}은 삭제 표시라 되돌릴 내용이 없음: 그 앞 Revision을 고르세요`);
  const local = await store.readAll();
  const bad = local.unreadable.find((n) => n === JsonStore.fileName(id));
  if (bad) throw new Error(`JSON 파일 ${bad}을 읽지 못함: 먼저 고치세요`);
  const current = local.records.get(id);
  const next = restoredFields(current, revision, executionColumns);
  return { revision, current, next, changed: changedFields(current ?? {}, next) };
}

/** Write a restore plan to JSON and mark it in history. The sheet follows on the next sync. */
export async function applyRestore(store: JsonStore, history: HistoryStore, id: string, plan: RestorePlan, executionColumns: string[]): Promise<Revision> {
  await store.write(id, plan.next);
  return history.append({ kind: "restore", from: plan.revision.rev, fields: definitionFields(plan.next, executionColumns) }, id);
}
