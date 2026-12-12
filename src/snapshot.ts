import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Side } from "./merge.ts";
import { hashFields, SCHEMA_VERSION, type Fields } from "./model.ts";
import { atomicWrite, parseJson } from "./store.ts";

/** Most snapshots kept per Suite; past it the oldest unpinned one goes. */
export const MAX_SNAPSHOTS = 10;

/**
 * A saved state of one Suite's local JSON, kept in <dataDir>/snapshots (committed with the TCs):
 *   index.json            the list, newest last
 *   <id>.json             manifest: TC ID -> content hash
 *   objects/<hash>.json   TC fields, written once and shared by every snapshot that has them
 * Equal content (ignoring key order and empty cells, as everywhere else) gives one object, so ten
 * snapshots of a mostly unchanged Suite cost about one copy plus what changed.
 */
export interface SnapshotInfo {
  id: string;
  label: string;
  at: string;
  pinned: boolean;
  count: number;
}

interface Manifest {
  schemaVersion: number;
  id: string;
  label: string;
  at: string;
  tcs: Record<string, string>;
}

export interface SnapshotDiff {
  /** In the current JSON but not in the snapshot. */
  added: string[];
  /** In the snapshot but no longer in the current JSON. */
  removed: string[];
  /** In both with different content. */
  changed: string[];
}

export class SnapshotError extends Error {}

/** <YYYYMMDD>-<HHMMSS> with an optional -<n> when two saves land in the same second. Checked part by part (no nested repetition). */
function isSnapshotId(id: string): boolean {
  const parts = id.split("-");
  if (parts.length < 2 || parts.length > 3) return false;
  const [date = "", time = "", n] = parts;
  return /^\d{8}$/.test(date) && /^\d{6}$/.test(time) && (n === undefined || /^\d{1,9}$/.test(n));
}

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function diffSnapshot(snapshot: Record<string, string>, current: Side): SnapshotDiff {
  const added: string[] = [];
  const changed: string[] = [];
  for (const [id, fields] of current) {
    const h = snapshot[id];
    if (h === undefined) added.push(id);
    else if (h !== hashFields(fields)) changed.push(id);
  }
  const removed = Object.keys(snapshot).filter((id) => !current.has(id));
  return { added: added.sort(), removed: removed.sort(), changed: changed.sort() };
}

export const isEmptyDiff = (d: SnapshotDiff) => d.added.length + d.removed.length + d.changed.length === 0;

export class SnapshotStore {
  readonly dir: string;

  constructor(dataDir: string) {
    this.dir = join(dataDir, "snapshots");
  }

  private get indexPath() {
    return join(this.dir, "index.json");
  }

  async list(): Promise<SnapshotInfo[]> {
    let raw: unknown;
    try {
      raw = parseJson(await readFile(this.indexPath, "utf8"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw new SnapshotError(`스냅샷 목록을 읽지 못함: ${(e as Error).message}`);
    }
    const data = raw as { schemaVersion?: unknown; snapshots?: unknown };
    if (data.schemaVersion !== SCHEMA_VERSION || !Array.isArray(data.snapshots)) throw new SnapshotError("스냅샷 목록 형식이 다름");
    return data.snapshots as SnapshotInfo[];
  }

  private async writeList(list: SnapshotInfo[]): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await atomicWrite(this.indexPath, JSON.stringify({ schemaVersion: SCHEMA_VERSION, snapshots: list }, null, 2) + "\n");
  }

  private checkId(id: string): void {
    if (!isSnapshotId(id)) throw new SnapshotError(`잘못된 스냅샷 ID: ${id}`);
  }

  async manifest(id: string): Promise<Manifest> {
    this.checkId(id);
    try {
      return parseJson(await readFile(join(this.dir, `${id}.json`), "utf8")) as Manifest;
    } catch (e) {
      throw new SnapshotError(`스냅샷 ${id}을 읽지 못함: ${(e as Error).message}`);
    }
  }

  async latest(): Promise<SnapshotInfo | undefined> {
    return (await this.list()).at(-1);
  }

  /** Differences between the newest snapshot and the current JSON; undefined when nothing was saved yet. */
  async dirty(current: Side): Promise<{ latest: SnapshotInfo; diff: SnapshotDiff } | undefined> {
    const latest = await this.latest();
    if (!latest) return undefined;
    return { latest, diff: diffSnapshot((await this.manifest(latest.id)).tcs, current) };
  }

  /**
   * Save the current JSON. Past MAX_SNAPSHOTS the oldest unpinned snapshot is removed;
   * if all are pinned nothing is saved. Returns the new snapshot and any removed ones.
   */
  async save(current: Side, label = "", now = new Date()): Promise<{ saved: SnapshotInfo; dropped: SnapshotInfo[] }> {
    const list = await this.list();
    const dropped: SnapshotInfo[] = [];
    const keep = [...list];
    while (keep.length >= MAX_SNAPSHOTS) {
      const i = keep.findIndex((s) => !s.pinned);
      if (i < 0) throw new SnapshotError(`스냅샷 ${MAX_SNAPSHOTS}개가 모두 고정됨: 고정을 풀거나 하나를 지운 뒤 저장하세요`);
      dropped.push(...keep.splice(i, 1));
    }
    let id = stamp(now);
    for (let n = 2; list.some((s) => s.id === id); n++) id = `${stamp(now)}-${n}`;

    await mkdir(join(this.dir, "objects"), { recursive: true });
    const tcs: Record<string, string> = {};
    for (const [tcId, fields] of [...current].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const h = hashFields(fields);
      tcs[tcId] = h;
      const path = join(this.dir, "objects", `${h}.json`);
      try {
        await readFile(path);
      } catch {
        await atomicWrite(path, JSON.stringify({ schemaVersion: SCHEMA_VERSION, fields: dropEmpty(fields) }, null, 2) + "\n");
      }
    }
    const saved: SnapshotInfo = { id, label: label.trim().slice(0, 80), at: now.toISOString(), pinned: false, count: current.size };
    const manifest: Manifest = { schemaVersion: SCHEMA_VERSION, id, label: saved.label, at: saved.at, tcs };
    await atomicWrite(join(this.dir, `${id}.json`), JSON.stringify(manifest, null, 2) + "\n");
    await this.writeList([...keep, saved]);
    for (const s of dropped) await rm(join(this.dir, `${s.id}.json`), { force: true });
    if (dropped.length) await this.collect();
    return { saved, dropped };
  }

  async setPinned(id: string, pinned: boolean): Promise<SnapshotInfo> {
    const list = await this.list();
    const s = list.find((x) => x.id === id);
    if (!s) throw new SnapshotError(`스냅샷 ${id} 없음`);
    s.pinned = pinned;
    await this.writeList(list);
    return s;
  }

  async remove(id: string): Promise<void> {
    const list = await this.list();
    if (!list.some((x) => x.id === id)) throw new SnapshotError(`스냅샷 ${id} 없음`);
    await this.writeList(list.filter((x) => x.id !== id));
    await rm(join(this.dir, `${id}.json`), { force: true });
    await this.collect();
  }

  /** The TCs of a snapshot, as fields. */
  async read(id: string): Promise<Side> {
    const m = await this.manifest(id);
    const out: Side = new Map();
    for (const [tcId, h] of Object.entries(m.tcs)) {
      if (!/^[0-9a-f]{16}$/.test(h)) throw new SnapshotError(`스냅샷 ${id}: 잘못된 해시 ${h}`);
      let obj: { fields?: Fields };
      try {
        obj = parseJson(await readFile(join(this.dir, "objects", `${h}.json`), "utf8")) as { fields?: Fields };
      } catch (e) {
        throw new SnapshotError(`스냅샷 ${id}: ${tcId}의 내용 파일을 읽지 못함 (${(e as Error).message})`);
      }
      out.set(tcId, obj.fields ?? {});
    }
    return out;
  }

  /** Remove content files no snapshot refers to any more. */
  private async collect(): Promise<void> {
    const used = new Set<string>();
    for (const s of await this.list()) for (const h of Object.values((await this.manifest(s.id)).tcs)) used.add(h);
    let files: string[] = [];
    try {
      files = await readdir(join(this.dir, "objects"));
    } catch {
      return;
    }
    for (const f of files) if (f.endsWith(".json") && !used.has(f.slice(0, -5))) await rm(join(this.dir, "objects", f), { force: true });
  }
}

function dropEmpty(fields: Fields): Fields {
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== "").sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
