import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseJson } from "./store.ts";

export type ProviderConfig =
  | { type: "sheets"; spreadsheetId: string; credentialsEnv: string; keyFile?: string }
  | { type: "file"; path: string };

/** One TestCase tab. Each source syncs on its own: own JSON folder, own base. */
export interface Source {
  /** Folder name under <dataDir>/sources. "" for the single-sheet layout (files directly in dataDir). */
  key: string;
  /** Spreadsheet holding the tab; undefined means provider.spreadsheetId. */
  spreadsheetId?: string;
  sheet: string;
  dataDir: string;
}

export function sourceLabel(src: Source): string {
  return src.key === "" ? src.sheet : src.key;
}

export interface Config {
  provider: ProviderConfig;
  sources: Source[];
  headerRow: number;
  idColumn: string;
  axes: string[];
  /** Header template used by `init`. Always starts with idColumn. */
  columns: string[];
  /** Column whose cells hold a context JSON object (see context.ts). */
  contextColumn?: string;
  fragmentSheet?: string;
  dataDir: string;
  /** Columns holding run results, not the TC definition (see history.ts). Undefined means ["결과"]. */
  executionColumns?: string[];
  /** More JSON deletions than this in one sync need an explicit count to apply. Undefined means 5. */
  deleteGuard?: number;
  /** More filled cells emptied in one sync than this need an explicit count to apply. Undefined means 5. */
  clearGuard?: number;
  /** Folder of copied CED product folders. Undefined means <config folder>/ced. */
  cedDir?: string;
  /** Rule tab: the approved basis TCs link to (context `requirements`). Undefined means no rules. */
  rules?: RulesConfig;
}

/**
 * One sheet tab of rules (one row per rule), synced like a TC tab into <dataDir>/rules.
 * A rule's TC Revision in that history is its version.
 */
export interface RulesConfig {
  sheet: string;
  spreadsheetId?: string;
  idColumn: string;
  /** Header template for init; starts with idColumn. */
  columns: string[];
  /** Columns whose change is a change of the rule itself (to be classified meaning/wording). */
  contentColumns: string[];
  dataDir: string;
}

export const DEFAULT_RULE_COLUMNS = ["규칙 ID", "기능", "규칙 내용", "출처", "상태"];
export const DEFAULT_RULE_CONTENT_COLUMNS = ["규칙 내용"];

/** Columns that hold run results, not the TC definition, when the config names none. */
export const DEFAULT_EXECUTION_COLUMNS = ["결과"];

export const DEFAULT_DELETE_GUARD = 5;

export function deleteGuardOf(cfg: Config): number {
  return cfg.deleteGuard ?? DEFAULT_DELETE_GUARD;
}

export const DEFAULT_CLEAR_GUARD = 5;

export function clearGuardOf(cfg: Config): number {
  return cfg.clearGuard ?? DEFAULT_CLEAR_GUARD;
}

export function executionColumnsOf(cfg: Config): string[] {
  return cfg.executionColumns ?? DEFAULT_EXECUTION_COLUMNS;
}

/** A common QA TestCase layout, used until the team fixes its own columns. */
export const DEFAULT_COLUMNS = ["ID", "대분류", "중분류", "소분류", "사전 조건", "동작", "기대 결과", "테스트데이터", "결과", "비고", "맥락", "환경"];

function str(o: Record<string, unknown>, key: string, where: string): string {
  const v = o[key];
  if (typeof v !== "string" || v.trim() === "") throw new Error(`설정 ${where}${key}: 비어 있지 않은 문자열이어야 함`);
  return v;
}

/** Relative paths in the config resolve against the config file's folder. */
export function parseConfig(raw: unknown, baseDir: string): Config {
  if (typeof raw !== "object" || raw === null) throw new Error("설정은 JSON 객체여야 함");
  const o = raw as Record<string, unknown>;
  const p = o.provider as Record<string, unknown> | undefined;
  if (typeof p !== "object" || p === null) throw new Error("설정 provider: 객체여야 함");

  let provider: ProviderConfig;
  if (p.type === "sheets") {
    provider = {
      type: "sheets",
      spreadsheetId: str(p, "spreadsheetId", "provider."),
      credentialsEnv: typeof p.credentialsEnv === "string" ? p.credentialsEnv : "TC2J_GOOGLE_KEY",
      keyFile: typeof p.keyFile === "string" && p.keyFile !== "" ? resolve(baseDir, p.keyFile) : undefined,
    };
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(provider.credentialsEnv)) {
      throw new Error("설정 provider.credentialsEnv: 환경 변수 이름이어야 함(키 파일 경로는 provider.keyFile에)");
    }
  } else if (p.type === "file") {
    provider = { type: "file", path: resolve(baseDir, str(p, "path", "provider.")) };
  } else {
    throw new Error('설정 provider.type: "sheets" 또는 "file"');
  }

  const axes = o.axes ?? [];
  if (!Array.isArray(axes) || axes.some((a) => typeof a !== "string")) throw new Error("설정 axes: 문자열 배열");
  const headerRow = o.headerRow ?? 1;
  if (typeof headerRow !== "number" || !Number.isInteger(headerRow) || headerRow < 1) throw new Error("설정 headerRow: 1 이상 정수");

  const idColumn = str(o, "idColumn", "");
  const columnsRaw = o.columns ?? DEFAULT_COLUMNS;
  if (!Array.isArray(columnsRaw) || columnsRaw.some((c) => typeof c !== "string" || c.trim() === "")) {
    throw new Error("설정 columns: 비어 있지 않은 문자열 배열");
  }
  const columns = [idColumn, ...(columnsRaw as string[]).filter((c) => c !== idColumn)];
  const executionColumns = o.executionColumns ?? DEFAULT_EXECUTION_COLUMNS;
  if (!Array.isArray(executionColumns) || executionColumns.some((c) => typeof c !== "string" || c.trim() === "")) {
    throw new Error("설정 executionColumns: 비어 있지 않은 문자열 배열");
  }
  if (executionColumns.includes(idColumn)) throw new Error(`설정 executionColumns: ID 열 "${idColumn}"은 넣을 수 없음`);
  const deleteGuard = o.deleteGuard ?? DEFAULT_DELETE_GUARD;
  if (typeof deleteGuard !== "number" || !Number.isInteger(deleteGuard) || deleteGuard < 0) throw new Error("설정 deleteGuard: 0 이상 정수(0이면 모든 삭제를 확인)");
  const clearGuard = o.clearGuard ?? DEFAULT_CLEAR_GUARD;
  if (typeof clearGuard !== "number" || !Number.isInteger(clearGuard) || clearGuard < 0) throw new Error("설정 clearGuard: 0 이상 정수(0이면 모든 비우기를 확인)");
  if (o.cedDir !== undefined && (typeof o.cedDir !== "string" || o.cedDir.trim() === "")) throw new Error("설정 cedDir: 비어 있지 않은 문자열");
  const cedDir = resolve(baseDir, typeof o.cedDir === "string" ? o.cedDir : "ced");
  const dataDir = resolve(baseDir, typeof o.dataDir === "string" ? o.dataDir : "data");
  const fragmentSheet = typeof o.fragmentSheet === "string" && o.fragmentSheet !== "" ? o.fragmentSheet : undefined;

  const sources = parseSources(o, provider, dataDir, fragmentSheet);
  return {
    provider,
    sources,
    rules: parseRules(o.rules, provider, dataDir, sources, fragmentSheet),
    headerRow,
    idColumn,
    axes: axes as string[],
    columns,
    contextColumn: typeof o.contextColumn === "string" && o.contextColumn !== "" ? o.contextColumn : undefined,
    fragmentSheet,
    dataDir,
    executionColumns: executionColumns as string[],
    deleteGuard,
    clearGuard,
    cedDir,
  };
}

/**
 * Either `"sheet": "TC"` (one tab, JSON directly in dataDir) or
 * `"sources": [{ "key", "sheet", "spreadsheetId"? }]` (JSON in dataDir/sources/<key>).
 */
function parseSources(o: Record<string, unknown>, provider: ProviderConfig, dataDir: string, fragmentSheet?: string): Source[] {
  if (o.sources !== undefined && o.sheet !== undefined) throw new Error("설정 sheet와 sources는 함께 쓸 수 없음(sources에 모두 등록)");
  if (o.sources === undefined) return [{ key: "", sheet: str(o, "sheet", ""), dataDir }];

  if (!Array.isArray(o.sources) || o.sources.length === 0) throw new Error("설정 sources: 비어 있지 않은 배열");
  const sources: Source[] = [];
  const tabs = new Set<string>();
  o.sources.forEach((raw: unknown, i) => {
    const where = `sources[${i}].`;
    if (typeof raw !== "object" || raw === null) throw new Error(`설정 ${where.slice(0, -1)}: 객체여야 함`);
    const s = raw as Record<string, unknown>;
    const key = str(s, "key", where);
    if (!/^[\p{L}\p{N}_-]+$/u.test(key)) throw new Error(`설정 ${where}key "${key}": 글자·숫자·_·-만(폴더 이름으로 씀)`);
    if (sources.some((x) => x.key.toLowerCase() === key.toLowerCase())) throw new Error(`설정 ${where}key "${key}" 중복`);
    let spreadsheetId: string | undefined;
    if (s.spreadsheetId !== undefined) {
      if (provider.type !== "sheets") throw new Error(`설정 ${where}spreadsheetId: provider.type이 "sheets"일 때만`);
      spreadsheetId = str(s, "spreadsheetId", where);
      if (spreadsheetId === provider.spreadsheetId) spreadsheetId = undefined;
    }
    const sheet = str(s, "sheet", where);
    const tab = `${spreadsheetId ?? ""}\u0000${sheet}`;
    if (tabs.has(tab)) throw new Error(`설정 ${where}sheet "${sheet}": 같은 스프레드시트의 같은 탭이 이미 등록됨`);
    if (spreadsheetId === undefined && sheet === fragmentSheet) throw new Error(`설정 ${where}sheet "${sheet}": 조각 탭(fragmentSheet)과 같음`);
    tabs.add(tab);
    sources.push({ key, spreadsheetId, sheet, dataDir: join(dataDir, "sources", key) });
  });
  return sources;
}

/** `"rules": { "sheet": "규칙", "idColumn"?, "columns"?, "contentColumns"?, "spreadsheetId"? }` */
function parseRules(raw: unknown, provider: ProviderConfig, dataDir: string, sources: Source[], fragmentSheet?: string): RulesConfig | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("설정 rules: 객체여야 함");
  const r = raw as Record<string, unknown>;
  const sheet = str(r, "sheet", "rules.");
  const idColumn = r.idColumn === undefined ? DEFAULT_RULE_COLUMNS[0]! : str(r, "idColumn", "rules.");
  const list = (key: string, fallback: string[]): string[] => {
    const v = r[key] ?? fallback;
    if (!Array.isArray(v) || v.length === 0 || v.some((c) => typeof c !== "string" || c.trim() === "")) throw new Error(`설정 rules.${key}: 비어 있지 않은 문자열 배열`);
    return v as string[];
  };
  // The default template's ID column gives way to a custom idColumn.
  const columns = [idColumn, ...list("columns", DEFAULT_RULE_COLUMNS).filter((c) => c !== idColumn && (r.columns !== undefined || c !== DEFAULT_RULE_COLUMNS[0]))];
  const contentColumns = list("contentColumns", DEFAULT_RULE_CONTENT_COLUMNS);
  if (contentColumns.includes(idColumn)) throw new Error(`설정 rules.contentColumns: ID 열 "${idColumn}"은 넣을 수 없음`);
  for (const c of contentColumns) if (!columns.includes(c)) throw new Error(`설정 rules.contentColumns "${c}": rules.columns에 없음`);
  let spreadsheetId: string | undefined;
  if (r.spreadsheetId !== undefined) {
    if (provider.type !== "sheets") throw new Error('설정 rules.spreadsheetId: provider.type이 "sheets"일 때만');
    spreadsheetId = str(r, "spreadsheetId", "rules.");
    if (spreadsheetId === provider.spreadsheetId) spreadsheetId = undefined;
  }
  if (spreadsheetId === undefined && sheet === fragmentSheet) throw new Error(`설정 rules.sheet "${sheet}": 조각 탭(fragmentSheet)과 같음`);
  if (sources.some((s) => s.sheet === sheet && s.spreadsheetId === spreadsheetId)) throw new Error(`설정 rules.sheet "${sheet}": TC 탭과 같음(규칙은 별도 탭)`);
  return { sheet, spreadsheetId, idColumn, columns, contentColumns, dataDir: join(dataDir, "rules") };
}

/**
 * The rule tab as a sync target: same merge, guards and history as a TC tab,
 * with its own ID column and header, and no context, execution or axis columns.
 */
export function rulesTarget(cfg: Config): { cfg: Config; src: Source } | undefined {
  const r = cfg.rules;
  if (!r) return undefined;
  const src: Source = { key: "", sheet: r.sheet, spreadsheetId: r.spreadsheetId, dataDir: r.dataDir };
  return {
    cfg: { ...cfg, idColumn: r.idColumn, columns: r.columns, contextColumn: undefined, executionColumns: [], axes: [], fragmentSheet: undefined, sources: [src], headerRow: 1 },
    src,
  };
}

/** Pick sources by key; no key means all of them. */
export function selectSources(cfg: Config, key?: string): Source[] {
  if (key === undefined) return cfg.sources;
  const found = cfg.sources.filter((s) => s.key === key || (s.key === "" && s.sheet === key));
  if (found.length === 0) throw new Error(`source "${key}" 없음 (등록: ${cfg.sources.map(sourceLabel).join(", ")})`);
  return found;
}

export async function loadConfig(path: string): Promise<Config> {
  const abs = resolve(path);
  return parseConfig(parseJson(await readFile(abs, "utf8")), dirname(abs));
}
