import { randomBytes, randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, join, resolve } from "node:path";
import { clearGuardOf, deleteGuardOf, executionColumnsOf, parseConfig, sourceLabel, type Config, type Source } from "../config.ts";
import { parseContext } from "../context.ts";
import { expand, type Fragments } from "../fragments.ts";
import { applyRestore, changedFields, HistoryStore, planRestore } from "../history.ts";
import { applyInit, planInit, type TabPlan } from "../init.ts";
import type { TableProvider } from "../provider.ts";
import type { Fields } from "../model.ts";
import { buildPreview } from "../preview.ts";
import type { ProviderFor } from "../providers.ts";
import { JsonStore, parseJson } from "../store.ts";
import { applySync, LocalChangedError, MassClearError, MassDeleteError, planSync, readFragments, SheetChangedError, SyncBlockedError, type Plan } from "../sync.ts";

const STATIC_DIR = join(import.meta.dirname, "static");
const STATIC: Record<string, string> = {
  "/": "index.html",
  "/app.js": "app.js",
  "/style.css": "style.css",
};
const TYPES: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8" };
const MAX_BODY = 1 << 20;

class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Dashboard {
  server: Server;
  /** Required in the X-TC2J-Token header of every API call; embedded in the page. */
  token: string;
  /** Resolves once listening; gives the bound port. */
  listen(port: number): Promise<number>;
}

/**
 * The owner's local workbench: view rows and JSON, edit JSON, preview what a
 * sync would do to the sheet, apply it, and restore from history.
 * Listens on 127.0.0.1 only. Every API call needs the per-run token and a
 * local Host header, so other web pages and rebinding DNS names cannot drive it.
 */
export interface DashboardOptions {
  /** Config file the dashboard may edit to add or remove sources. Without it, source management is off. */
  configPath?: string;
}

export function createDashboard(initial: Config, providerFor: ProviderFor, opts: DashboardOptions = {}): Dashboard {
  const token = randomBytes(24).toString("hex");
  const plans = new Map<number, { planId: string; plan: Plan }>();
  let initPlan: { planId: string; snapshot: string } | undefined;
  let cfg = initial;
  let port = 0;
  const configPath = opts.configPath ? resolve(opts.configPath) : undefined;

  /** Raw config JSON, for edits that keep every other key as the owner wrote it. */
  async function readRawConfig(): Promise<Record<string, unknown>> {
    if (!configPath) throw new HttpError(409, "설정 파일 경로 없이 시작됨: 탭 등록은 CLI serve --config로 시작했을 때만");
    const raw = parseJson(await readFile(configPath, "utf8"));
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new HttpError(409, "설정 파일이 JSON 객체가 아님");
    return raw as Record<string, unknown>;
  }

  /** Validate, write the config file, and switch to it. Plans made under the old config are dropped (indexes shift). */
  async function saveConfig(raw: Record<string, unknown>): Promise<void> {
    let next: Config;
    try {
      next = parseConfig(raw, dirname(configPath!));
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
    const tmp = `${configPath}.tmp-${process.pid}`;
    await writeFile(tmp, JSON.stringify(raw, null, 2) + "\n", "utf8");
    await rename(tmp, configPath!);
    cfg = next;
    plans.clear();
    initPlan = undefined;
  }

  /** Tabs to prepare, grouped by spreadsheet like CLI init; the fragment tab belongs to the default spreadsheet. */
  async function planAllInit(): Promise<Array<{ spreadsheetId: string | null; provider: TableProvider; plans: TabPlan[] }>> {
    const groups = new Map<string, Source[]>([["", []]]);
    for (const s of cfg.sources) groups.set(s.spreadsheetId ?? "", [...(groups.get(s.spreadsheetId ?? "") ?? []), s]);
    const out = [];
    for (const [id, sources] of groups) {
      const provider = await providerFor(id || undefined);
      out.push({ spreadsheetId: id || null, provider, plans: await planInit(cfg, provider, sources, id === "") });
    }
    return out;
  }

  const source = (i: string): { src: Source; index: number } => {
    const index = Number(i);
    const src = Number.isInteger(index) ? cfg.sources[index] : undefined;
    if (!src) throw new HttpError(404, `source ${i} 없음`);
    return { src, index };
  };

  async function fragments(): Promise<Fragments> {
    try {
      return new Map(Object.entries(parseJson(await readFile(join(cfg.dataDir, "fragments.json"), "utf8")) as Record<string, string>));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return new Map();
      throw e;
    }
  }

  async function state() {
    const exec = executionColumnsOf(cfg);
    const sources = [];
    for (const [index, src] of cfg.sources.entries()) {
      const store = new JsonStore(src.dataDir);
      const local = await store.readAll();
      let syncedAt: string | null = null;
      try {
        syncedAt = (parseJson(await readFile(store.basePath, "utf8")) as { syncedAt?: string }).syncedAt ?? null;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
      sources.push({ index, key: src.key, label: sourceLabel(src), sheet: src.sheet, spreadsheetId: src.spreadsheetId ?? null, tcCount: local.records.size, issues: local.issues, syncedAt });
    }
    return {
      provider: cfg.provider.type,
      configEditable: configPath !== undefined,
      fragmentSheet: cfg.fragmentSheet ?? null,
      deleteGuard: deleteGuardOf(cfg),
      clearGuard: clearGuardOf(cfg),
      idColumn: cfg.idColumn,
      columns: cfg.columns,
      axes: cfg.axes,
      contextColumn: cfg.contextColumn ?? null,
      executionColumns: exec,
      sources,
    };
  }

  async function listTcs(src: Source) {
    const store = new JsonStore(src.dataDir);
    const history = new HistoryStore(src.dataDir);
    const local = await store.readAll();
    const frags = await fragments();
    const tcs = [];
    for (const [id, fields] of local.records) {
      const expanded: Record<string, { text: string; unknown: string[] }> = {};
      for (const [k, v] of Object.entries(fields)) {
        const e = expand(v, frags);
        if (e.text !== v || e.unknown.length) expanded[k] = e;
      }
      const ctx = cfg.contextColumn ? parseContext(fields[cfg.contextColumn] ?? "") : undefined;
      const last = (await history.read(id).catch(() => [])).at(-1);
      tcs.push({
        id,
        file: JsonStore.fileName(id),
        fields,
        expanded,
        context: ctx ? { value: ctx.value ?? null, errors: ctx.errors } : null,
        revision: last ? { rev: last.rev, kind: last.kind, at: last.at } : null,
      });
    }
    return { tcs, issues: local.issues };
  }

  function checkFields(id: string, raw: unknown): Fields {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new HttpError(400, "fields는 객체여야 함");
    const fields: Fields = {};
    for (const [k, v] of Object.entries(raw)) {
      if (k.trim() === "") throw new HttpError(400, "빈 열 이름");
      if (typeof v !== "string") throw new HttpError(400, `"${k}" 값은 문자열이어야 함`);
      fields[k] = v;
    }
    fields[cfg.idColumn] = id;
    return fields;
  }

  function checkId(raw: unknown): string {
    if (typeof raw !== "string" || raw.trim() === "" || raw !== raw.trim() || /[\r\n\t]/.test(raw)) throw new HttpError(400, "ID는 앞뒤 공백·줄바꿈 없는 문자열");
    return raw;
  }

  async function route(req: IncomingMessage, url: URL): Promise<unknown> {
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    const method = req.method ?? "GET";
    // /api/state
    if (parts.length === 2 && parts[1] === "state" && method === "GET") return state();
    // /api/init: preview (no body.apply) or apply the previewed tab/header plan.
    if (parts.length === 2 && parts[1] === "init" && method === "POST") {
      const body = (await readBody(req)) as { apply?: unknown; planId?: unknown };
      const groups = await planAllInit();
      const tabs = groups.flatMap((g) => g.plans.map((p) => ({ spreadsheetId: g.spreadsheetId, sheet: p.sheet, create: p.create, added: p.added, existing: p.existing, refused: p.refused ?? null })));
      const snapshot = JSON.stringify(groups.map((g) => [g.spreadsheetId, g.plans]));
      if (body.apply !== true) {
        initPlan = { planId: randomUUID(), snapshot };
        return { planId: initPlan.planId, tabs, changes: tabs.filter((x) => !x.refused && x.added.length > 0).length };
      }
      if (!initPlan || initPlan.planId !== body.planId) throw new HttpError(409, "이 미리 보기는 최신이 아님: 다시 미리 보기하세요");
      if (initPlan.snapshot !== snapshot) {
        initPlan = undefined;
        throw new HttpError(409, "미리 보기 이후 시트의 탭·헤더가 바뀜: 아무것도 쓰지 않음. 다시 미리 보기하세요");
      }
      initPlan = undefined;
      for (const g of groups) await applyInit(g.provider, g.plans);
      return { applied: true, tabs };
    }
    // /api/sources: register a tab (config edit only; the tab itself is made by init).
    if (parts.length === 2 && parts[1] === "sources" && method === "POST") {
      const body = (await readBody(req)) as { key?: unknown; sheet?: unknown; spreadsheetId?: unknown };
      const raw = await readRawConfig();
      if (raw.sources === undefined) {
        throw new HttpError(409, '설정이 단일 "sheet" 형식: 탭을 여럿 두려면 설정을 "sources"로 바꾸고 기존 data/tcs·.sync·history를 data/sources/<key>/로 옮겨야 함(직접, README 참고)');
      }
      if (!Array.isArray(raw.sources)) throw new HttpError(409, "설정 sources가 배열이 아님");
      const entry: Record<string, unknown> = { key: body.key, sheet: body.sheet };
      if (typeof body.spreadsheetId === "string" && body.spreadsheetId.trim() !== "") entry.spreadsheetId = body.spreadsheetId.trim();
      await saveConfig({ ...raw, sources: [...raw.sources, entry] });
      return { ok: true, index: cfg.sources.length - 1, note: "설정에 등록함. 시트에 탭이 없으면 '탭·헤더 준비'로 만드세요" };
    }
    if (parts[1] !== "sources" || parts[2] === undefined) throw new HttpError(404, "없는 API");
    const { src, index } = source(parts[2]);
    const store = new JsonStore(src.dataDir);
    const history = new HistoryStore(src.dataDir);
    const exec = executionColumnsOf(cfg);
    const rest = parts.slice(3);

    // DELETE /api/sources/:i {key}: unregister from the config. JSON, base and history stay on disk.
    if (rest.length === 0 && method === "DELETE") {
      const body = (await readBody(req)) as { key?: unknown };
      if (body.key !== src.key) throw new HttpError(409, "탭 목록이 바뀜: 새로 고친 뒤 다시 하세요");
      const raw = await readRawConfig();
      if (!Array.isArray(raw.sources)) throw new HttpError(409, '설정이 단일 "sheet" 형식: 하나뿐인 탭은 해제할 수 없음');
      if (raw.sources.length <= 1) throw new HttpError(409, "마지막 탭은 해제할 수 없음");
      const kept = raw.sources.filter((s) => !(typeof s === "object" && s !== null && (s as { key?: unknown }).key === src.key));
      if (kept.length !== raw.sources.length - 1) throw new HttpError(409, `설정에서 key "${src.key}"를 하나로 찾지 못함`);
      await saveConfig({ ...raw, sources: kept });
      return { ok: true, kept: src.dataDir, note: `설정에서만 뺌. JSON·이력은 ${src.dataDir}에 남아 있음(다시 등록하면 이어서 씀)` };
    }

    if (rest.length === 1 && rest[0] === "tcs" && method === "GET") return listTcs(src);
    if (rest.length === 1 && rest[0] === "tcs" && method === "POST") {
      const body = (await readBody(req)) as { id?: unknown; fields?: unknown };
      const id = checkId(body.id);
      const local = await store.readAll();
      if (local.records.has(id) || local.unreadable.includes(JsonStore.fileName(id))) throw new HttpError(409, `TC "${id}" 이미 있음`);
      await store.write(id, checkFields(id, body.fields ?? {}));
      return { ok: true, id };
    }
    if (rest.length === 2 && rest[0] === "tcs") {
      const id = checkId(rest[1]);
      if (method === "PUT") {
        const body = (await readBody(req)) as { fields?: unknown };
        const local = await store.readAll();
        if (!local.records.has(id)) throw new HttpError(404, `TC "${id}" 없음(새 TC는 POST)`);
        await store.write(id, checkFields(id, body.fields));
        return { ok: true, id };
      }
      if (method === "DELETE") {
        const local = await store.readAll();
        if (!local.records.has(id)) throw new HttpError(404, `TC "${id}" 없음`);
        await store.delete(id);
        return { ok: true, id, note: "JSON만 지움. 시트 행은 지우지 않으며 다음 Preview에 '시트 행 삭제 필요'로 보임" };
      }
    }
    if (rest.length === 3 && rest[0] === "tcs" && rest[2] === "history" && method === "GET") {
      const id = checkId(rest[1]);
      const revisions = await history.read(id);
      return {
        id,
        executionColumns: exec,
        revisions: revisions.map((r, i) => ({ ...r, changed: i === 0 ? [] : changedFields(revisions[i - 1]!.fields, r.fields) })),
      };
    }
    if (rest.length === 3 && rest[0] === "tcs" && rest[2] === "restore" && method === "POST") {
      const id = checkId(rest[1]);
      const body = (await readBody(req)) as { rev?: unknown; apply?: unknown };
      if (typeof body.rev !== "number" || !Number.isInteger(body.rev)) throw new HttpError(400, "rev는 정수");
      let rp;
      try {
        rp = await planRestore(store, history, id, body.rev, exec);
      } catch (e) {
        throw new HttpError(400, (e as Error).message);
      }
      const changes = rp.changed.map((field) => ({ field, before: rp.current?.[field] ?? "", after: rp.next[field] ?? "" }));
      if (body.apply !== true || changes.length === 0) return { applied: false, changes };
      const made = await applyRestore(store, history, id, rp, exec);
      return { applied: true, changes, revision: made };
    }
    if (rest.length === 1 && rest[0] === "preview" && method === "POST") {
      const provider = await providerFor(src.spreadsheetId);
      const plan = await planSync(cfg, src, provider, store);
      const planId = randomUUID();
      plans.set(index, { planId, plan });
      return { planId, label: sourceLabel(src), sheet: src.sheet, ...buildPreview(plan, cfg.columns) };
    }
    if (rest.length === 1 && rest[0] === "apply" && method === "POST") {
      const body = (await readBody(req)) as { planId?: unknown; allowDeletes?: unknown; allowClears?: unknown };
      const held = plans.get(index);
      if (!held || held.planId !== body.planId) throw new HttpError(409, "이 Preview는 최신이 아님: 다시 Preview하세요");
      const allowDeletes = typeof body.allowDeletes === "number" ? body.allowDeletes : undefined;
      // Checked before the plan is used up, so the owner can confirm the count and retry.
      if (held.plan.deletes.needsConfirm && allowDeletes !== held.plan.deletes.count) {
        throw new HttpError(409, `JSON ${held.plan.deletes.count}개 삭제 예정(기준 ${held.plan.deletes.limit}개 초과): 삭제 개수를 확인값으로 입력하세요`);
      }
      const allowClears = typeof body.allowClears === "number" ? body.allowClears : undefined;
      if (held.plan.clears.needsConfirm && allowClears !== held.plan.clears.count) {
        throw new HttpError(409, `채워진 칸 ${held.plan.clears.count}개 비우기 예정(기준 ${held.plan.clears.limit}개 초과): 비우기 개수를 확인값으로 입력하세요`);
      }
      plans.delete(index);
      const provider = await providerFor(src.spreadsheetId);
      try {
        const revisions = await applySync(cfg, src, provider, store, held.plan, { allowDeletes, allowClears });
        const frag = await readFragments(cfg, await providerFor(undefined));
        if (frag.fragments) await new JsonStore(cfg.dataDir).writeJson("fragments.json", Object.fromEntries(frag.fragments));
        return { applied: true, revisions, conflicts: held.plan.merge.conflicts.length, held: held.plan.held.size };
      } catch (e) {
        if (e instanceof SyncBlockedError || e instanceof SheetChangedError || e instanceof LocalChangedError || e instanceof MassDeleteError || e instanceof MassClearError) {
          throw new HttpError(409, `반영 중단, 아무것도 쓰지 않음: ${e.message}. 다시 Preview하세요`);
        }
        throw e;
      }
    }
    throw new HttpError(404, "없는 API");
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const host = req.headers.host ?? "";
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, { error: "로컬 주소로만 접속" });
    const url = new URL(req.url ?? "/", `http://${host}`);

    const file = STATIC[url.pathname];
    if (file && req.method === "GET") {
      let body = await readFile(join(STATIC_DIR, file), "utf8");
      if (file === "index.html") body = body.replace("__TC2J_TOKEN__", token);
      res.writeHead(200, {
        "content-type": TYPES[file.split(".").pop()!]!,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'self'; frame-ancestors 'none'",
      });
      res.end(body);
      return;
    }
    if (!url.pathname.startsWith("/api/")) return send(res, 404, { error: "없음" });
    if (req.headers["x-tc2j-token"] !== token) return send(res, 403, { error: "토큰 없음 또는 틀림" });
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== `http://${host}`) return send(res, 403, { error: "다른 출처의 요청" });
    try {
      send(res, 200, await route(req, url));
    } catch (e) {
      if (e instanceof HttpError) send(res, e.status, { error: e.message });
      else send(res, 500, { error: (e as Error).message });
    }
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e: unknown) => send(res, 500, { error: (e as Error).message }));
  });

  return {
    server,
    token,
    listen: (want) =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(want, "127.0.0.1", () => {
          const addr = server.address();
          port = typeof addr === "object" && addr ? addr.port : want;
          resolve(port);
        });
      }),
  };
}

function send(res: ServerResponse, status: number, data: unknown): void {
  if (res.headersSent) return;
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(JSON.stringify(data));
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!(req.headers["content-type"] ?? "").startsWith("application/json")) throw new HttpError(415, "application/json만 받음");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "본문이 너무 큼");
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("객체가 아님");
    return data as Record<string, unknown>;
  } catch (e) {
    throw new HttpError(400, `JSON 본문을 읽지 못함 (${(e as Error).message})`);
  }
}
