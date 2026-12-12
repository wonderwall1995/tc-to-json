import { mkdir, readdir, readFile, rm, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { SCHEMA_VERSION, type Fields } from "./model.ts";
import type { Side } from "./merge.ts";

/**
 * Local JSON side: one file per TestCase in <dataDir>/tcs,
 * plus the last synced state in <dataDir>/.sync/base.json.
 */
export class JsonStore {
  readonly dir: string;
  readonly tcsDir: string;
  readonly basePath: string;

  constructor(dataDir: string) {
    this.dir = dataDir;
    this.tcsDir = join(dataDir, "tcs");
    this.basePath = join(dataDir, ".sync", "base.json");
  }

  static fileName(id: string): string {
    const safe = /^[A-Za-z0-9._-]+$/.test(id) && !id.startsWith(".") ? id : `~${encodeURIComponent(id)}`;
    return `${safe}.json`;
  }

  async readAll(): Promise<{ records: Side; issues: string[]; unreadable: string[] }> {
    const records: Side = new Map();
    const issues: string[] = [];
    const unreadable: string[] = [];
    let names: string[] = [];
    try {
      names = await readdir(this.tcsDir);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    for (const name of names.filter((n) => n.endsWith(".json")).sort()) {
      const path = join(this.tcsDir, name);
      try {
        const data = parseJson(await readFile(path, "utf8"));
        const version = (data as { schemaVersion?: unknown } | null)?.schemaVersion;
        if (version !== undefined && version !== SCHEMA_VERSION) {
          issues.push(`${name}: 지원하지 않는 schemaVersion ${JSON.stringify(version)} (이 도구는 ${SCHEMA_VERSION})`);
          unreadable.push(name);
          continue;
        }
        const rec = toRecord(data);
        if (!rec) {
          issues.push(`${name}: { id, fields } 형식이 아님`);
          unreadable.push(name);
          continue;
        }
        if (JsonStore.fileName(rec.id) !== name) {
          issues.push(`${name}: 파일 이름이 id "${rec.id}"와 맞지 않음`);
          unreadable.push(name);
          continue;
        }
        records.set(rec.id, rec.fields);
      } catch (e) {
        issues.push(`${name}: JSON 읽기 실패 (${(e as Error).message})`);
        unreadable.push(name);
      }
    }
    return { records, issues, unreadable };
  }

  async write(id: string, fields: Fields): Promise<void> {
    await mkdir(this.tcsDir, { recursive: true });
    await atomicWrite(join(this.tcsDir, JsonStore.fileName(id)), JSON.stringify({ schemaVersion: SCHEMA_VERSION, id, fields }, null, 2) + "\n");
  }

  async delete(id: string): Promise<void> {
    await rm(join(this.tcsDir, JsonStore.fileName(id)), { force: true });
  }

  async readBase(): Promise<Side> {
    try {
      const data = parseJson(await readFile(this.basePath, "utf8")) as { records?: Record<string, Fields> };
      return new Map(Object.entries(data.records ?? {}));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return new Map();
      throw e;
    }
  }

  async writeBase(base: Side): Promise<void> {
    await mkdir(join(this.dir, ".sync"), { recursive: true });
    const records = Object.fromEntries([...base.entries()].sort(([a], [b]) => a.localeCompare(b)));
    await atomicWrite(this.basePath, JSON.stringify({ syncedAt: new Date().toISOString(), records }, null, 2) + "\n");
  }

  async writeJson(name: string, data: unknown): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await atomicWrite(join(this.dir, name), JSON.stringify(data, null, 2) + "\n");
  }
}

/** Editors on Windows often save UTF-8 with a BOM; accept it. */
export function parseJson(text: string): unknown {
  return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) as unknown;
}

function toRecord(data: unknown): { id: string; fields: Fields } | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const { id, fields } = data as { id?: unknown; fields?: unknown };
  if (typeof id !== "string" || id === "" || typeof fields !== "object" || fields === null) return undefined;
  const out: Fields = {};
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v !== "string") return undefined;
    out[k] = v;
  }
  return { id, fields: out };
}

export async function atomicWrite(path: string, text: string): Promise<void> {
  const tmp = `${path}.tmp-${process.pid}`;
  await writeFile(tmp, text, "utf8");
  await rename(tmp, path);
}
