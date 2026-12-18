import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, join, resolve } from "node:path";
import { clearGuardOf, deleteGuardOf, executionColumnsOf, parseConfig, rulesTarget, sourceLabel, type Config, type Source } from "../config.ts";
import { approve, blockers, ProposalBlockedError, ProposalStore, reject } from "../proposals.ts";
import { candidatesFor, classify, gitUserName, impactOf, linkTc, loadRules, parseChangeKind, pendingChanges, reviewTc, unlinkTc } from "../rules.ts";
import { isDeprecated, parseContext } from "../context.ts";
import { loadCed } from "../ced.ts";
import { checkDeclaration, coverage, readNotApplicable, setNotApplicable } from "../coverage.ts";
import { expand, type Fragments } from "../fragments.ts";
import { conflictText, diagnose } from "../health.ts";
import { applyRestore, changedFields, HistoryStore, planRestore } from "../history.ts";
import { applyInit, planInit, type TabPlan } from "../init.ts";
import type { TableProvider } from "../provider.ts";
import type { Fields } from "../model.ts";
import { buildPreview } from "../preview.ts";
import { diffSnapshot, isEmptyDiff, MAX_SNAPSHOTS, SnapshotError, SnapshotStore } from "../snapshot.ts";
import type { ProviderFor } from "../providers.ts";
import { atomicWrite, JsonStore, parseJson } from "../store.ts";
import { readView, setHidden, setRowHidden, writeRanges, writeRowOrder } from "../view.ts";
import { applySync, LocalChangedError, MassClearError, MassDeleteError, planSync, readFragments, SheetChangedError, SyncBlockedError, type Plan } from "../sync.ts";

const STATIC_DIR = join(import.meta.dirname, "static");
const STATIC: Record<string, string> = {
  "/": "index.html",
  "/app.js": "app.js",
  "/style.css": "style.css",
  "/help.js": "help.js",
  "/fonts/PretendardVariable.woff2": "fonts/PretendardVariable.woff2",
};
/** Served only with the dev option (pnpm dev): the UI inspector. */
const DEV_STATIC: Record<string, string> = {
  "/inspector.js": "inspector.js",
  "/inspector.css": "inspector.css",
};
const DEV_TAGS = '<link rel="stylesheet" href="/inspector.css">\n  <script type="module" src="/inspector.js"></script>';
const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  woff2: "font/woff2",
};
const MAX_BODY = 1 << 20;
const bodyCache = new WeakMap<IncomingMessage, { body: Record<string, unknown>; size: number }>();
function orderedRowIds(ids: string[], order: string[] = []): string[] {
  const ranks = new Map(order.map((id, i) => [id, i]));
  return ids.sort((a, b) => (ranks.get(a) ?? order.length) - (ranks.get(b) ?? order.length));
}
/** JSON import sends many TC files at once. */
const MAX_IMPORT_BODY = 16 << 20;
const MAX_IMPORT_RECORDS = 5000;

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
  /** Development mode (pnpm dev): serve and load the UI inspector. Off for plain serve. */
  dev?: boolean;
  /** Reviewer name for rule classifications, reviews and links. Undefined: Git user.name. */
  reviewer?: string;
}

export function createDashboard(initial: Config, providerFor: ProviderFor, opts: DashboardOptions = {}): Dashboard {
  const token = randomBytes(24).toString("hex");
  const tokenBytes = Buffer.from(token);
  const protectionConfirmations = new Map<string, { signature: string; expires: number }>();
  let rowCreation: Promise<unknown> = Promise.resolve();
  async function protection(s: Source) {
    try {
      const provider = await providerFor(s.spreadsheetId);
      if (!provider.sheetProtection) {
        if (cfg.provider.type !== "file") throw new Error("보호 상태 조회 미지원");
        return { protected: false, warningOnly: false, checkedAt: new Date().toISOString() };
      }
      const status = await provider.sheetProtection(s.sheet);
      if (typeof status.protected !== "boolean") throw new Error("보호 정보 형식 오류");
      return { ...status, checkedAt: new Date().toISOString() };
    } catch {
      return { protected: null, warningOnly: false, checkedAt: new Date().toISOString(), error: "보호 상태를 확인하지 못해 수정을 차단했습니다." };
    }
  }
  /** Constant-time compare, so response timing does not leak how much of a guess was right. */
  const tokenMatches = (given: unknown): boolean => {
    if (typeof given !== "string") return false;
    const g = Buffer.from(given);
    return g.length === tokenBytes.length && timingSafeEqual(g, tokenBytes);
  };
  const plans = new Map<number, { planId: string; plan: Plan }>();
  let initPlan: { planId: string; snapshot: string } | undefined;
  let cfg = initial;
  let port = 0;
  const configPath = opts.configPath ? resolve(opts.configPath) : undefined;

  /** Raw config JSON, for edits that keep every other key as the owner wrote it. */
  async function readRawConfig(): Promise<Record<string, unknown>> {
    if (!configPath) throw new HttpError(409, "설정 파일 경로 없이 시작됨: Suite 등록은 CLI serve --config로 시작했을 때만");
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
    const rt = rulesTarget(cfg);
    if (rt) {
      const provider = await providerFor(rt.src.spreadsheetId);
      out.push({ spreadsheetId: rt.src.spreadsheetId ?? null, provider, plans: await planInit(rt.cfg, provider, [rt.src], false) });
    }
    return out;
  }

  /** Rule tab is plan slot -1 next to the Suites' indexes. */
  const RULES_SLOT = -1;

  async function rulesIndex() {
    return cfg.rules ? loadRules(cfg.rules) : undefined;
  }

  function needRules() {
    if (!cfg.rules) throw new HttpError(409, '설정 rules(규칙 탭)가 없음: {"rules": {"sheet": "규칙"}}를 추가하세요');
    if (!cfg.contextColumn) throw new HttpError(409, "설정 contextColumn이 없어 맥락 requirements를 쓸 수 없음");
    return { rules: cfg.rules, contextColumn: cfg.contextColumn };
  }

  /** Reviewer: Git user.name in the config file's folder (or the working folder). */
  async function reviewer(): Promise<string> {
    if (opts.reviewer) return opts.reviewer;
    const name = await gitUserName(configPath ? dirname(configPath) : process.cwd());
    if (!name) throw new HttpError(409, "검토자 이름을 정하지 못함: Git user.name을 설정하세요");
    return name;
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
      sources.push({ index, key: src.key, label: sourceLabel(src), sheet: src.sheet, spreadsheetId: src.spreadsheetId ?? null, tcCount: local.records.size, issues: local.issues, syncedAt, protection: await protection(src) });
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
      rules: cfg.rules ? { sheet: cfg.rules.sheet, idColumn: cfg.rules.idColumn, contentColumns: cfg.rules.contentColumns } : null,
    };
  }

  async function listTcs(src: Source, index: number) {
    const store = new JsonStore(src.dataDir);
    const history = new HistoryStore(src.dataDir);
    const local = await store.readAll();
    const frags = await fragments();
    const ced = cfg.contextColumn ? await loadCed(cfg.cedDir ?? "ced") : undefined;
    const rules = await rulesIndex().catch(() => undefined);
    // Conflicts are known only from this Suite's last Preview (the sheet is read on Preview only).
    const held = plans.get(index)?.plan;
    const conflicts = new Map<string, string[]>();
    for (const c of held?.merge.conflicts ?? []) conflicts.set(c.id, [...(conflicts.get(c.id) ?? []), conflictText(c)]);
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
        health: diagnose({
          name: id,
          fields,
          contextColumn: cfg.contextColumn,
          ced,
          fragments: frags,
          lastRevisionAt: last && last.kind !== "deleted" ? last.at : undefined,
          rules,
          sheet: held && { conflicts: conflicts.get(id) ?? [], held: held.held.get(id) },
        }),
      });
    }
    // A broken view.json must not hide the TC list: show everything and say why.
    const view = await readView(src.dataDir).catch((e: Error) => ({ hiddenColumns: [], error: e.message }));
    const order = "rowOrder" in view ? view.rowOrder : undefined;
    if (order) {
      const ranks = new Map(order.map((id, i) => [id, i]));
      tcs.sort((a, b) => (ranks.get(a.id) ?? order.length) - (ranks.get(b.id) ?? order.length));
    }
    return { tcs, issues: local.issues, view, health:{ sheetRead: Boolean(held), cedNotes: ced?.notes.length ?? 0 }, snapshot: await snapshotState(src.dataDir, local.records) };
  }

  /** For the red dot: is the current JSON different from the newest snapshot (or never saved)? */
  async function snapshotState(dataDir: string, records: Map<string, Fields>) {
    const snaps = new SnapshotStore(dataDir);
    try {
      const d = await snaps.dirty(records);
      const count = (await snaps.list()).length;
      if (!d) return { count, max: MAX_SNAPSHOTS, latest: null, dirty: records.size > 0, diff: null };
      return { count, max: MAX_SNAPSHOTS, latest: d.latest, dirty: !isEmptyDiff(d.diff), diff: { added: d.diff.added.length, removed: d.diff.removed.length, changed: d.diff.changed.length } };
    } catch (e) {
      return { count: 0, max: MAX_SNAPSHOTS, latest: null, dirty: true, diff: null, error: (e as Error).message };
    }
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
    // Common column metadata is a safe subset, never the credential-bearing raw config.
    if (parts.length === 2 && parts[1] === "columns" && method === "GET") return { columns: cfg.columns, idColumn: cfg.idColumn, axes: cfg.axes, executionColumns: executionColumnsOf(cfg), contextColumn: cfg.contextColumn ?? null };
    if (parts.length === 2 && parts[1] === "columns" && method === "POST") {
      const body = (await readBody(req)) as { from?: unknown; to?: unknown };
      if (typeof body.from !== "string" || typeof body.to !== "string" || !body.to.trim() || body.to !== body.to.trim() || /[\r\n\t]/.test(body.to)) throw new HttpError(400, "from/to 열 이름이 필요함");
      const from = body.from, to = body.to;
      if (from === to) return { ok: true };
      const raw = await readRawConfig();
      if (cfg.columns.includes(to)) throw new HttpError(409, "같은 이름의 열이 이미 있음");
      const nextRaw = { ...raw, idColumn: cfg.idColumn === from ? to : cfg.idColumn, columns: cfg.columns.map((c) => c === from ? to : c), axes: cfg.axes.map((c) => c === from ? to : c), executionColumns: executionColumnsOf(cfg).map((c) => c === from ? to : c), ...(cfg.contextColumn === from ? { contextColumn: to } : {}) };
      parseConfig(nextRaw, dirname(configPath!));
      const changes: Array<{ store: JsonStore; id: string; before: Fields; after: Fields }> = [];
      const views: Array<{ dataDir: string; before: Awaited<ReturnType<typeof readView>> }> = [];
      let found = cfg.columns.includes(from);
      for (const s of cfg.sources) {
        const view = await readView(s.dataDir);
        if (view.hiddenColumns.includes(from) || view.hiddenRanges?.some((r) => r.axis === "columns" && r.targets.includes(from))) views.push({ dataDir: s.dataDir, before: view });
        const target = new JsonStore(s.dataDir), local = await target.readAll();
        if (local.unreadable.length) throw new HttpError(409, "읽지 못한 TC가 있어 열 이름을 변경하지 않음");
        for (const [id, fields] of local.records) {
          if (Object.hasOwn(fields, to)) throw new HttpError(409, "TC에 대상 열 이름이 이미 있음");
          if (Object.hasOwn(fields, from)) {
            found = true;
            const after = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k === from ? to : k, v]));
            changes.push({ store: target, id, before: fields, after });
          }
        }
      }
      if (!found) throw new HttpError(404, "열 없음");
      if (!cfg.columns.includes(from)) nextRaw.columns.push(to);
      const applied: typeof changes = [];
      const appliedViews: typeof views = [];
      try {
        for (const c of changes) { await c.store.write(c.id, c.after); applied.push(c); }
        for (const v of views) {
          await atomicWrite(join(v.dataDir, "view.json"), JSON.stringify({ schemaVersion: 1, ...v.before, hiddenColumns: v.before.hiddenColumns.map((c) => c === from ? to : c), ...(v.before.hiddenRanges ? { hiddenRanges: v.before.hiddenRanges.map((r) => r.axis === "columns" ? { ...r, targets: r.targets.map((c) => c === from ? to : c) } : r) } : {}) }, null, 2) + "\n");
          appliedViews.push(v);
        }
        await saveConfig(nextRaw);
      } catch (e) {
        for (const v of appliedViews.reverse()) await atomicWrite(join(v.dataDir, "view.json"), JSON.stringify({ schemaVersion: 1, ...v.before }, null, 2) + "\n");
        for (const c of applied.reverse()) await c.store.write(c.id, c.before);
        throw e;
      }
      plans.clear();
      return { ok: true, changed: changes.length, note: "모든 Suite의 로컬 TC와 공통 설정 변경. 시트 열 이름은 별도로 맞춰야 함." };
    }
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
        throw new HttpError(409, '설정이 단일 "sheet" 형식: Suite를 여럿 두려면 설정을 "sources"로 바꾸고 기존 data/tcs·.sync·history를 data/sources/<key>/로 옮겨야 함(직접, README 참고)');
      }
      if (!Array.isArray(raw.sources)) throw new HttpError(409, "설정 sources가 배열이 아님");
      const entry: Record<string, unknown> = { key: body.key, sheet: body.sheet };
      if (typeof body.spreadsheetId === "string" && body.spreadsheetId.trim() !== "") entry.spreadsheetId = body.spreadsheetId.trim();
      await saveConfig({ ...raw, sources: [...raw.sources, entry] });
      return { ok: true, index: cfg.sources.length - 1, note: "설정에 등록함. 시트에 탭이 없으면 '탭·헤더 준비'로 만드세요" };
    }
    // POST /api/coverage/not-applicable {axes, cell, reason, on}: declare or withdraw one cell (<dataDir>/coverage.json).
    if (parts.length === 3 && parts[1] === "coverage" && parts[2] === "not-applicable" && method === "POST") {
      const body = (await readBody(req)) as { axes?: unknown; cell?: unknown; reason?: unknown; on?: unknown };
      let decl;
      try {
        decl = checkDeclaration({ axes: body.axes, cell: body.cell, reason: body.reason }, "요청");
      } catch (e) {
        throw new HttpError(400, (e as Error).message);
      }
      return { notApplicable: await setNotApplicable(cfg.dataDir, decl, body.on !== false) };
    }
    // POST /api/rules/classify {rule, rev, kind: meaning|wording}: a person's call on one rule content change.
    if (parts.length === 3 && parts[1] === "rules" && parts[2] === "classify" && method === "POST") {
      const { rules } = needRules();
      const body = (await readBody(req)) as { rule?: unknown; rev?: unknown; kind?: unknown };
      const kind = typeof body.kind === "string" ? parseChangeKind(body.kind) : undefined;
      if (typeof body.rule !== "string" || typeof body.rev !== "number" || !Number.isInteger(body.rev) || !kind) throw new HttpError(400, "rule(문자열)·rev(정수)·kind(meaning|wording) 필요");
      try {
        return await classify(rules, await loadRules(rules), body.rule, body.rev, kind, await reviewer());
      } catch (e) {
        if (e instanceof HttpError) throw e;
        throw new HttpError(400, (e as Error).message);
      }
    }
    // POST /api/rules/preview, /api/rules/apply: sync the rule tab like a Suite (same merge, guards and history).
    if (parts.length === 3 && parts[1] === "rules" && (parts[2] === "preview" || parts[2] === "apply") && method === "POST") {
      const rt = rulesTarget(cfg);
      if (!rt) throw new HttpError(409, "설정 rules(규칙 탭)가 없음");
      const provider = await providerFor(rt.src.spreadsheetId);
      const rstore = new JsonStore(rt.src.dataDir);
      if (parts[2] === "preview") {
        const plan = await planSync(rt.cfg, rt.src, provider, rstore);
        const planId = randomUUID();
        plans.set(RULES_SLOT, { planId, plan });
        return { planId, sheet: rt.src.sheet, ...buildPreview(plan, rt.cfg.columns) };
      }
      const body = (await readBody(req)) as { planId?: unknown; allowDeletes?: unknown; allowClears?: unknown };
      const held = plans.get(RULES_SLOT);
      if (!held || held.planId !== body.planId) throw new HttpError(409, "이 Preview는 최신이 아님: 다시 Preview하세요");
      plans.delete(RULES_SLOT);
      try {
        const revisions = await applySync(rt.cfg, rt.src, provider, rstore, held.plan, {
          allowDeletes: typeof body.allowDeletes === "number" ? body.allowDeletes : undefined,
          allowClears: typeof body.allowClears === "number" ? body.allowClears : undefined,
        });
        return { applied: true, revisions, pending: pendingChanges(await loadRules(cfg.rules!)).length };
      } catch (e) {
        if (e instanceof SyncBlockedError || e instanceof SheetChangedError || e instanceof LocalChangedError || e instanceof MassDeleteError || e instanceof MassClearError) {
          throw new HttpError(409, `반영 중단, 아무것도 쓰지 않음: ${e.message}. 다시 Preview하세요`);
        }
        throw e;
      }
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
      if (body.key !== src.key) throw new HttpError(409, "Suite 목록이 바뀜: 새로 고친 뒤 다시 하세요");
      const raw = await readRawConfig();
      if (!Array.isArray(raw.sources)) throw new HttpError(409, '설정이 단일 "sheet" 형식: 하나뿐인 Suite는 해제할 수 없음');
      if (raw.sources.length <= 1) throw new HttpError(409, "마지막 Suite는 해제할 수 없음");
      const kept = raw.sources.filter((s) => !(typeof s === "object" && s !== null && (s as { key?: unknown }).key === src.key));
      if (kept.length !== raw.sources.length - 1) throw new HttpError(409, `설정에서 key "${src.key}"를 하나로 찾지 못함`);
      await saveConfig({ ...raw, sources: kept });
      return { ok: true, kept: src.dataDir, note: `설정에서만 뺌. JSON·이력은 ${src.dataDir}에 남아 있음(다시 등록하면 이어서 씀)` };
    }

    if (rest.length === 1 && rest[0] === "tcs" && method === "GET") return listTcs(src, index);

    // GET /api/sources/:i/impact: rules with their changes, this Suite's TCs by impact, and link candidates.
    if (rest.length === 1 && rest[0] === "impact" && method === "GET") {
      const { contextColumn } = needRules();
      const index = (await rulesIndex())!;
      const local = await store.readAll();
      const records = [...local.records].map(([id, fields]) => ({ name: id, fields }));
      const { candidates, links } = candidatesFor(cfg, contextColumn, index, records);
      return {
        rules: [...index.rules.values()].sort((a, b) => a.id.localeCompare(b.id)).map((r) => ({ id: r.id, rev: r.rev, deleted: r.deleted, content: index.contentColumns.map((c) => r.fields[c] ?? "").join(" / "), changes: r.changes })),
        contentColumns: index.contentColumns,
        pending: pendingChanges(index),
        impacts: records.map((r) => impactOf(r.name, r.fields, contextColumn, index)),
        candidates,
        links,
        issues: [...index.issues, ...local.issues],
      };
    }
    // GET /api/sources/:i/proposals: every proposal of this Suite, with why an open one cannot be applied now.
    // POST /api/sources/:i/proposals/:id/approve {edits?, note?}: approve whole (After edits allowed) = write local JSON.
    // POST /api/sources/:i/proposals/:id/reject {note?}
    if (rest[0] === "proposals") {
      const pstore = new ProposalStore(src.dataDir);
      const pctx = { cfg, src, rules: await rulesIndex() };
      if (rest.length === 1 && method === "GET") {
        const { proposals, issues } = await pstore.list();
        const local = await store.readAll();
        const out = [];
        for (const p of proposals) out.push({ ...p, blockers: p.status === "open" ? await blockers(pctx, p) : [], exists: local.records.has(p.tc) });
        return { proposals: out, issues };
      }
      if (rest.length === 3 && (rest[2] === "approve" || rest[2] === "reject") && method === "POST") {
        const body = (await readBody(req)) as { edits?: unknown; note?: unknown };
        let p;
        try {
          p = await pstore.read(rest[1]!);
        } catch (e) {
          throw new HttpError(404, (e as Error).message);
        }
        const note = typeof body.note === "string" ? body.note : "";
        const by = await reviewer();
        try {
          if (rest[2] === "reject") return { proposal: await reject(pctx, p, by, note) };
          const edits = body.edits ?? {};
          if (typeof edits !== "object" || edits === null || Array.isArray(edits) || Object.values(edits).some((v) => typeof v !== "string")) throw new HttpError(400, "edits는 {필드: After 문자열}");
          const done = await approve(pctx, p, by, edits as Record<string, string>, note);
          return { proposal: done.proposal, note: "로컬 JSON에 반영함. 시트에는 Preview → 적용으로 나갑니다." };
        } catch (e) {
          if (e instanceof ProposalBlockedError) throw new HttpError(409, `적용하지 않음: ${e.message}`);
          throw e;
        }
      }
    }
    // POST /api/sources/:i/tcs/:id/review {rule?}: "no change needed", reviewed version up to the current one.
    // POST /api/sources/:i/tcs/:id/link {rule, on}: link (at the current version) or unlink. Both write local JSON only.
    if (rest.length === 3 && rest[0] === "tcs" && (rest[2] === "review" || rest[2] === "link") && method === "POST") {
      const { rules, contextColumn } = needRules();
      const id = checkId(rest[1]);
      const body = (await readBody(req)) as { rule?: unknown; on?: unknown };
      const local = await store.readAll();
      const fields = local.records.get(id);
      if (!fields) throw new HttpError(404, `TC "${id}" 없음`);
      const index = await loadRules(rules);
      const by = await reviewer();
      try {
        if (rest[2] === "review") {
          const r = reviewTc(fields, contextColumn, index, by, undefined, typeof body.rule === "string" ? body.rule : undefined);
          if (r.updated.length) await store.write(id, r.fields);
          return { updated: r.updated, skipped: r.skipped, by };
        }
        if (typeof body.rule !== "string" || body.rule === "") throw new HttpError(400, "rule 필요");
        const next = body.on === false ? unlinkTc(fields, contextColumn, body.rule) : linkTc(fields, contextColumn, index, body.rule, by);
        await store.write(id, next);
        return { ok: true, context: next[contextColumn] ?? "", by };
      } catch (e) {
        if (e instanceof HttpError) throw e;
        throw new HttpError(400, (e as Error).message);
      }
    }

    // Display settings of this Suite (<dataDir>/view.json). Hiding a column changes the dashboard only.
    if (rest.length === 1 && rest[0] === "view" && method === "GET") return readView(src.dataDir);
    if (rest[0] === "view" && rest[1] === "ranges") {
      const local = await store.readAll();
      if (local.unreadable.length) throw new HttpError(409, "읽지 못한 TC가 있어 범위를 등록할 수 없음");
      const columns = [...new Set([...cfg.columns, ...[...local.records.values()].flatMap((f) => Object.keys(f))])];
      const rows = orderedRowIds([...local.records.keys()], (await readView(src.dataDir)).rowOrder);
      const layoutId = createHash("sha256").update(JSON.stringify([columns, rows])).digest("hex");
      const view = await readView(src.dataDir);
      if (rest.length === 2 && method === "GET") return { columns, rows, layoutId, view };
      if (rest.length === 3 && method === "DELETE") return writeRanges(src.dataDir, (view.hiddenRanges ?? []).filter((r) => r.id !== rest[2]));
      if (rest.length === 2 && method === "POST") {
        const body = (await readBody(req)) as { axis?: unknown; from?: unknown; to?: unknown; layoutId?: unknown };
        if (body.axis !== "columns" && body.axis !== "rows") throw new HttpError(400, "axis 필요");
        const from = Number(body.from), to = Number(body.to), values = body.axis === "columns" ? columns : rows;
        if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > values.length) throw new HttpError(400, "범위를 확인하세요");
        if (body.layoutId !== layoutId) throw new HttpError(409, "행/열 순서가 바뀜: 창을 다시 열어 확인하세요");
        const targets = values.slice(from - 1, to);
        if (body.axis === "columns" && targets.includes(cfg.idColumn)) throw new HttpError(400, "ID 열은 숨길 수 없습니다");
        return writeRanges(src.dataDir, [...(view.hiddenRanges ?? []), { id: randomUUID(), axis: body.axis, from, to, targets }]);
      }
    }
    if (rest.length === 2 && rest[0] === "view" && rest[1] === "rows" && method === "POST") {
      const body = (await readBody(req)) as { id?: unknown; hidden?: unknown };
      return setRowHidden(src.dataDir, checkId(body.id), body.hidden !== false);
    }
    if (rest.length === 1 && rest[0] === "manage" && method === "POST") throw new HttpError(405, "여러 행 추가는 더 이상 제공하지 않습니다. R+를 사용하세요.");
    if (rest.length === 1 && rest[0] === "rows" && method === "POST") {
      const body = await readBody(req);
      if (Object.keys(body).length) throw new HttpError(400, "R+는 한 번에 빈 행 하나만 추가합니다.");
      const create = async () => {
        const local = await store.readAll();
        if (local.unreadable.length) throw new HttpError(409, "읽지 못한 TC가 있어 행을 추가하지 않음");
        const view = await readView(src.dataDir);
        const usedIds = new Set([...local.records.keys(), ...(view.rowOrder ?? [])]);
        let next = 1;
        let id: string;
        do { id = `TC-${String(next++).padStart(4, "0")}`; } while (usedIds.has(id) || (await history.read(id)).length > 0);
        const order = orderedRowIds([...local.records.keys()], view.rowOrder);
        await store.write(id, { [cfg.idColumn]: id });
        try { await writeRowOrder(src.dataDir, [...new Set([...(view.rowOrder ?? []), ...order, id])]); }
        catch (e) { await store.delete(id); throw e; }
        return { ok: true, id };
      };
      const result = rowCreation.then(create);
      rowCreation = result.catch(() => undefined);
      return result;
    }
    // POST /api/sources/:i/view/hidden {column, hidden}
    if (rest.length === 2 && rest[0] === "view" && rest[1] === "hidden" && method === "POST") {
      const body = (await readBody(req)) as { column?: unknown; hidden?: unknown };
      if (typeof body.column !== "string" || body.column.trim() === "") throw new HttpError(400, "column은 비어 있지 않은 문자열");
      if (body.column === cfg.idColumn) throw new HttpError(400, `ID 열 "${cfg.idColumn}"은 숨길 수 없음`);
      return setHidden(src.dataDir, body.column, body.hidden !== false);
    }

    // GET /api/sources/:i/coverage?a=<축>&b=<축>: this Suite's local JSON cut along two axes.
    if (rest.length === 1 && rest[0] === "coverage" && method === "GET") {
      const a = url.searchParams.get("a") ?? "";
      const b = url.searchParams.get("b") ?? "";
      if (a === "" || b === "" || a === b) throw new HttpError(400, "서로 다른 축 두 개(a, b)가 필요함");
      const local = await store.readAll();
      const deprecated = new Set(cfg.contextColumn ? [...local.records].filter(([, f]) => isDeprecated(f[cfg.contextColumn!] ?? "")).map(([id]) => id) : []);
      return { ...coverage(local.records, a, b, undefined, undefined, { deprecated, notApplicable: await readNotApplicable(cfg.dataDir) }), issues: local.issues };
    }

    // Snapshots of this Suite's local JSON (header '저장').
    if (rest[0] === "snapshots") {
      const snaps = new SnapshotStore(src.dataDir);
      try {
        if (rest.length === 1 && method === "GET") {
          const local = await store.readAll();
          return { max: MAX_SNAPSHOTS, snapshots: await snaps.list(), state: await snapshotState(src.dataDir, local.records) };
        }
        if (rest.length === 1 && method === "POST") {
          const body = (await readBody(req)) as { label?: unknown };
          const local = await store.readAll();
          if (local.unreadable.length) throw new HttpError(409, `읽지 못한 JSON이 있어 저장하지 않음: ${local.unreadable.join(", ")}`);
          return await snaps.save(local.records, typeof body.label === "string" ? body.label : "");
        }
        const id = rest[1]!;
        if (rest.length === 2 && method === "DELETE") {
          await snaps.remove(id);
          return { ok: true };
        }
        if (rest.length === 3 && rest[2] === "pin" && method === "POST") {
          const body = (await readBody(req)) as { pinned?: unknown };
          return await snaps.setPinned(id, body.pinned === true);
        }
        if (rest.length === 3 && rest[2] === "diff" && method === "GET") {
          const local = await store.readAll();
          const snap = await snaps.read(id);
          const d = diffSnapshot((await snaps.manifest(id)).tcs, local.records);
          return {
            ...d,
            fields: Object.fromEntries(d.changed.map((tc) => [tc, changedFields(snap.get(tc)!, local.records.get(tc)!).map((f) => ({ field: f, snapshot: snap.get(tc)![f] ?? "", current: local.records.get(tc)![f] ?? "" }))])),
          };
        }
        // Restore: put local JSON back to the snapshot (re-add removed, roll back changed, delete added).
        // Preview first; apply only the previewed plan. The sheet follows through Preview -> apply.
        if (rest.length === 3 && rest[2] === "restore" && method === "POST") {
          const body = (await readBody(req)) as { apply?: unknown; planId?: unknown };
          const local = await store.readAll();
          if (local.unreadable.length) throw new HttpError(409, `읽지 못한 JSON이 있어 되돌리지 않음: ${local.unreadable.join(", ")}`);
          const snap = await snaps.read(id);
          const d = diffSnapshot((await snaps.manifest(id)).tcs, local.records);
          const planId = createHash("sha256").update(JSON.stringify([id, [...local.records].map(([k, v]) => [k, v])])).digest("hex");
          const plan = { planId, restore: d.removed, rollback: d.changed, remove: d.added };
          if (body.apply !== true) return plan;
          if (body.planId !== planId) throw new HttpError(409, "미리 본 뒤 JSON이 바뀜: 아무것도 쓰지 않음. 다시 미리 보기하세요");
          for (const tc of [...d.removed, ...d.changed]) await store.write(tc, { ...snap.get(tc)!, [cfg.idColumn]: tc });
          for (const tc of d.added) await store.delete(tc);
          return { ...plan, applied: true };
        }
      } catch (e) {
        if (e instanceof SnapshotError) throw new HttpError(409, e.message);
        throw e;
      }
    }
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
        throw new HttpError(405, "수동 행 삭제는 현재 제공하지 않습니다.");
      }
    }
    // POST /api/sources/:i/import {records:[{name?, schemaVersion?, id, fields}]}: preview what each record does
    // to local JSON; with {apply:true, planId} write the adds and updates (only if nothing changed since).
    if (rest.length === 1 && rest[0] === "import" && method === "POST") {
      const body = (await readBody(req, MAX_IMPORT_BODY)) as { records?: unknown; apply?: unknown; planId?: unknown };
      if (!Array.isArray(body.records) || body.records.length === 0) throw new HttpError(400, "records는 비어 있지 않은 배열");
      if (body.records.length > MAX_IMPORT_RECORDS) throw new HttpError(413, `한 번에 ${MAX_IMPORT_RECORDS}개까지`);
      const local = await store.readAll();
      const seen = new Set<string>();
      const items: { name: string; id: string | null; action: "add" | "update" | "same" | "invalid"; changed: string[]; reason?: string; fields?: Fields }[] = [];
      for (const [i, raw] of body.records.entries()) {
        const r = (typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw : {}) as { name?: unknown; schemaVersion?: unknown; id?: unknown; fields?: unknown };
        const name = typeof r.name === "string" && r.name ? r.name : `#${i + 1}`;
        try {
          if (r.schemaVersion !== undefined && r.schemaVersion !== 1) throw new HttpError(400, `지원하지 않는 schemaVersion ${JSON.stringify(r.schemaVersion)}`);
          const id = checkId(r.id);
          const fields = checkFields(id, r.fields);
          if (seen.has(id)) throw new HttpError(400, "가져올 목록 안에 같은 ID가 또 있음");
          seen.add(id);
          if (local.unreadable.includes(JsonStore.fileName(id))) throw new HttpError(409, "기존 JSON 파일을 읽지 못함: 먼저 고치세요");
          const existing = local.records.get(id);
          const changed = existing ? changedFields(existing, fields) : Object.keys(fields).filter((k) => fields[k] !== "");
          items.push({ name, id, action: !existing ? "add" : changed.length ? "update" : "same", changed, fields });
        } catch (e) {
          items.push({ name, id: typeof r.id === "string" ? r.id : null, action: "invalid", changed: [], reason: (e as Error).message });
        }
      }
      const writes = items.filter((x) => x.action === "add" || x.action === "update");
      const planId = createHash("sha256")
        .update(JSON.stringify(writes.map((x) => [x.id, x.action, x.fields, local.records.get(x.id!) ?? null])))
        .digest("hex");
      const counts = { add: 0, update: 0, same: 0, invalid: 0 };
      for (const x of items) counts[x.action]++;
      const summary = { planId, counts, items: items.map(({ fields: _f, ...x }) => x) };
      if (body.apply !== true) return summary;
      if (body.planId !== planId) throw new HttpError(409, "미리 본 뒤 JSON이 바뀜: 아무것도 쓰지 않음. 다시 불러오기 하세요");
      for (const x of writes) await store.write(x.id!, x.fields!);
      return { ...summary, applied: writes.length };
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

    const file = STATIC[url.pathname] ?? (opts.dev ? DEV_STATIC[url.pathname] : undefined);
    if (file && req.method === "GET") {
      const ext = file.split(".").pop()!;
      let body: string | Buffer;
      if (ext === "woff2") body = await readFile(join(STATIC_DIR, file));
      else body = await readFile(join(STATIC_DIR, file), "utf8");
      if (file === "index.html") body = (body as string).replace("__TC2J_TOKEN__", token).replace("<!--TC2J_DEV-->", opts.dev ? DEV_TAGS : "");
      res.writeHead(200, {
        "content-type": TYPES[ext]!,
        "cache-control": ext === "woff2" ? "max-age=86400" : "no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'self'; frame-ancestors 'none'",
      });
      res.end(body);
      return;
    }
    if (!url.pathname.startsWith("/api/")) return send(res, 404, { error: "없음" });
    if (!tokenMatches(req.headers["x-tc2j-token"])) return send(res, 403, { error: "토큰 없음 또는 틀림" });
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== `http://${host}`) return send(res, 403, { error: "다른 출처의 요청" });
    try {
      if (req.method !== "GET" && req.method !== "HEAD") {
        const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        const sourceIndex = parts[1] === "sources" && /^\d+$/.test(parts[2] ?? "") ? Number(parts[2]) : null;
        const target = sourceIndex === null ? undefined : cfg.sources[sourceIndex];
        const globalRename = parts[1] === "columns";
        const init = parts[1] === "init";
        const ruleApply = parts[1] === "rules" && parts[2] === "apply";
        const ruleMutation = parts[1] === "rules" && parts[2] !== "preview";
        const viewOnly = parts[3] === "view" || parts[3] === "preview";
        if (req.method === "DELETE" && parts[3] === "tcs" && parts.length === 5) throw new HttpError(405, "수동 행 삭제는 현재 제공하지 않습니다.");
        if ((target && !viewOnly) || globalRename || init || ruleMutation) {
          const body = req.method === "DELETE" && !req.headers["content-length"] && !req.headers["transfer-encoding"] ? {} : await readBody(req, parts[3] === "import" ? MAX_IMPORT_BODY : MAX_BODY);
          if (parts[3] === "manage") throw new HttpError(405, "여러 행 추가는 더 이상 제공하지 않습니다. R+를 사용하세요.");
          const previewOnly = ((parts[3] === "import" || parts[3] === "manage" || parts.at(-1) === "restore" || init) && body.apply !== true);
          if (!previewOnly) {
            const ruleSource = cfg.rules ? { sheet: cfg.rules.sheet, spreadsheetId: cfg.rules.spreadsheetId, key: "rules", dataDir: cfg.rules.dataDir } : undefined;
            const targets = init ? [...cfg.sources, ...(ruleSource ? [ruleSource] : [])] : globalRename ? cfg.sources : ruleMutation && ruleSource ? [ruleSource] : target ? [target] : [];
            const statuses = await Promise.all(targets.map(protection));
            if (statuses.some((s) => s.protected === null)) throw new HttpError(423, "보호 상태를 확인하지 못해 수정할 수 없습니다. 내보내기는 가능합니다.");
            if (statuses.some((s) => s.protected)) {
              if (init || ruleApply || parts[3] === "apply") throw new HttpError(423, "보호 시트 반영은 차단됩니다. 내보내기는 가능합니다.");
              const signature = createHash("sha256").update(JSON.stringify([req.method, url.pathname, body, targets.map((s) => [s.key, s.sheet, s.spreadsheetId])])).digest("hex");
              const confirmation = req.headers["x-tc2j-protected-confirm"];
              const held = typeof confirmation === "string" ? protectionConfirmations.get(confirmation) : undefined;
              if (typeof confirmation === "string") protectionConfirmations.delete(confirmation);
              if (!held || held.signature !== signature || held.expires < Date.now()) {
                for (const [key, value] of protectionConfirmations) if (value.expires < Date.now()) protectionConfirmations.delete(key);
                if (protectionConfirmations.size >= 128) protectionConfirmations.delete(protectionConfirmations.keys().next().value!);
                const challenge = randomUUID();
                protectionConfirmations.set(challenge, { signature, expires: Date.now() + 120000 });
                return send(res, 428, { error: "수정은 가능하지만 권장하지 않습니다. 저장할까요?", protectedConfirmation: challenge });
              }
            }
          }
        }
      }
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

async function readBody(req: IncomingMessage, limit = MAX_BODY): Promise<Record<string, unknown>> {
  const cached = bodyCache.get(req);
  if (cached) {
    if (cached.size > limit) throw new HttpError(413, "요청이 너무 큼");
    return cached.body;
  }
  if (!(req.headers["content-type"] ?? "").startsWith("application/json")) throw new HttpError(415, "application/json만 받음");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, "본문이 너무 큼");
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("객체가 아님");
    bodyCache.set(req, { body: data as Record<string, unknown>, size });
    return data as Record<string, unknown>;
  } catch (e) {
    throw new HttpError(400, `JSON 본문을 읽지 못함 (${(e as Error).message})`);
  }
}
