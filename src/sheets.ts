import { readFile } from "node:fs/promises";
import { JWT } from "google-auth-library";
import type { CellWrite, TableProvider } from "./provider.ts";
import { parseJson } from "./store.ts";

const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];
const API = "https://sheets.googleapis.com/v4/spreadsheets";

export function columnLetter(col: number): string {
  let n = col + 1;
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function a1(sheet: string, cell = ""): string {
  const quoted = `'${sheet.replace(/'/g, "''")}'`;
  return cell ? `${quoted}!${cell}` : quoted;
}

/**
 * Google Sheets through a service account key file.
 * Reads formatted text and writes RAW text, cell by cell, so untouched cells
 * (including formulas elsewhere in the row) are never rewritten.
 */
export class SheetsProvider implements TableProvider {
  private readonly keyFile: string;
  private readonly base: string;
  private client?: JWT;

  constructor(spreadsheetId: string, keyFile: string) {
    this.keyFile = keyFile;
    this.base = `${API}/${encodeURIComponent(spreadsheetId)}`;
  }

  private async getClient(): Promise<JWT> {
    if (this.client) return this.client;
    let key: { client_email?: unknown; private_key?: unknown };
    try {
      key = parseJson(await readFile(this.keyFile, "utf8")) as typeof key;
    } catch (e) {
      throw new Error(`서비스 계정 키 파일을 읽지 못함 (${(e as NodeJS.ErrnoException).code ?? (e as Error).message})`);
    }
    if (typeof key.client_email !== "string" || typeof key.private_key !== "string") {
      throw new Error("서비스 계정 키 파일에 client_email·private_key가 없음(JSON 키인지 확인)");
    }
    this.client = new JWT({ email: key.client_email, key: key.private_key, scopes: SCOPES });
    return this.client;
  }

  private async call<T>(url: string, method: "GET" | "POST", data?: unknown): Promise<T> {
    const client = await this.getClient();
    const res = await client.request<T>({ url, method, data, retry: true });
    return res.data;
  }

  async listSheets(): Promise<string[]> {
    const data = await this.call<{ sheets?: Array<{ properties?: { title?: string } }> }>(
      `${this.base}?fields=sheets.properties.title`,
      "GET",
    );
    return (data.sheets ?? []).map((s) => s.properties?.title ?? "").filter((t) => t !== "");
  }

  async addSheet(name: string): Promise<void> {
    await this.call(`${this.base}:batchUpdate`, "POST", { requests: [{ addSheet: { properties: { title: name } } }] });
  }

  async sheetProtection(sheet: string): Promise<{ protected: boolean; warningOnly: boolean }> {
    const data = await this.call<{ sheets?: Array<{ properties?: { title?: string }; protectedRanges?: Array<{ range?: { sheetId?: number; startRowIndex?: number; endRowIndex?: number; startColumnIndex?: number; endColumnIndex?: number }; warningOnly?: boolean }> }> }>(
      `${this.base}?fields=sheets(properties(title),protectedRanges(range,warningOnly))`, "GET");
    if (!Array.isArray(data.sheets)) throw new Error("시트 보호 정보를 확인하지 못함");
    const found = data.sheets.find((s) => s.properties?.title === sheet);
    if (!found) return { protected: false, warningOnly: false }; // A missing tab can still be created by init.
    const whole = (found.protectedRanges ?? []).filter((p) => p.range && (p.range.startRowIndex ?? 0) === 0 && (p.range.startColumnIndex ?? 0) === 0 && p.range.endRowIndex === undefined && p.range.endColumnIndex === undefined);
    return { protected: whole.length > 0, warningOnly: whole.length > 0 && whole.every((p) => p.warningOnly === true) };
  }

  async read(sheet: string): Promise<string[][]> {
    const url = `${this.base}/values/${encodeURIComponent(a1(sheet))}?valueRenderOption=FORMATTED_VALUE`;
    const data = await this.call<{ values?: unknown[][] }>(url, "GET");
    return (data.values ?? []).map((row) => row.map((v) => (v == null ? "" : String(v))));
  }

  async write(sheet: string, cells: CellWrite[], appends: string[][]): Promise<void> {
    if ((cells.length || appends.length) && (await this.sheetProtection(sheet)).protected) throw new Error("보호 시트에는 쓸 수 없습니다. JSON 내보내기를 사용하세요.");
    if (cells.length > 0) {
      await this.call(`${this.base}/values:batchUpdate`, "POST", {
        valueInputOption: "RAW",
        data: cells.map((c) => ({ range: a1(sheet, `${columnLetter(c.col)}${c.row}`), values: [[c.value]] })),
      });
    }
    if (appends.length > 0) {
      const range = encodeURIComponent(a1(sheet, "A1"));
      await this.call(`${this.base}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, "POST", {
        values: appends,
      });
    }
  }
}
