import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseJson } from "./store.ts";

export type ProviderConfig =
  | { type: "sheets"; spreadsheetId: string; credentialsEnv: string; keyFile?: string }
  | { type: "file"; path: string };

export interface Config {
  provider: ProviderConfig;
  sheet: string;
  headerRow: number;
  idColumn: string;
  axes: string[];
  /** Header template used by `init`. Always starts with idColumn. */
  columns: string[];
  /** Column whose cells hold a context JSON object (see context.ts). */
  contextColumn?: string;
  fragmentSheet?: string;
  dataDir: string;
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

  return {
    provider,
    sheet: str(o, "sheet", ""),
    headerRow,
    idColumn,
    axes: axes as string[],
    columns,
    contextColumn: typeof o.contextColumn === "string" && o.contextColumn !== "" ? o.contextColumn : undefined,
    fragmentSheet: typeof o.fragmentSheet === "string" && o.fragmentSheet !== "" ? o.fragmentSheet : undefined,
    dataDir: resolve(baseDir, typeof o.dataDir === "string" ? o.dataDir : "data"),
  };
}

export async function loadConfig(path: string): Promise<Config> {
  const abs = resolve(path);
  return parseConfig(parseJson(await readFile(abs, "utf8")), dirname(abs));
}
