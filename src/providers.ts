import type { Config } from "./config.ts";
import { FileProvider, type TableProvider } from "./provider.ts";

export type ProviderFor = (spreadsheetId?: string) => Promise<TableProvider>;

/** One provider per spreadsheet, created on first use. */
export function providers(cfg: Config): ProviderFor {
  const made = new Map<string, Promise<TableProvider>>();
  return (spreadsheetId) => {
    const key = spreadsheetId ?? "";
    let p = made.get(key);
    if (!p) {
      p = makeProvider(cfg, spreadsheetId);
      made.set(key, p);
    }
    return p;
  };
}

async function makeProvider(cfg: Config, spreadsheetId?: string): Promise<TableProvider> {
  if (cfg.provider.type === "file") return new FileProvider(cfg.provider.path);
  const keyFile = cfg.provider.keyFile ?? process.env[cfg.provider.credentialsEnv];
  if (!keyFile) {
    throw new Error(`서비스 계정 키 파일 경로를 설정 provider.keyFile 또는 환경 변수 ${cfg.provider.credentialsEnv}에 지정하세요`);
  }
  const { SheetsProvider } = await import("./sheets.ts");
  return new SheetsProvider(spreadsheetId ?? cfg.provider.spreadsheetId, keyFile);
}
