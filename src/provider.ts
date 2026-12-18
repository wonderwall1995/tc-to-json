import { readFile, writeFile } from "node:fs/promises";
import { parseJson } from "./store.ts";

/** A cell to overwrite. row is the 1-based sheet row, col the 0-based column. */
export interface CellWrite {
  row: number;
  col: number;
  value: string;
}

/** Where the TestCase table lives. Google Sheets is the real one; others serve tests and dry runs. */
export interface TableProvider {
  read(sheet: string): Promise<string[][]>;
  write(sheet: string, cells: CellWrite[], appends: string[][]): Promise<void>;
  listSheets(): Promise<string[]>;
  addSheet(name: string): Promise<void>;
  sheetProtection?(sheet: string): Promise<{ protected: boolean; warningOnly: boolean }>;
}

export class MemoryProvider implements TableProvider {
  sheets: Map<string, string[][]>;

  constructor(sheets: Record<string, string[][]> = {}) {
    this.sheets = new Map(Object.entries(sheets).map(([k, v]) => [k, v.map((r) => [...r])]));
  }

  async read(sheet: string): Promise<string[][]> {
    const values = this.sheets.get(sheet);
    if (!values) throw new Error(`시트 "${sheet}" 없음`);
    return values.map((r) => [...r]);
  }

  async write(sheet: string, cells: CellWrite[], appends: string[][]): Promise<void> {
    const values = this.sheets.get(sheet);
    if (!values) throw new Error(`시트 "${sheet}" 없음`);
    for (const { row, col, value } of cells) {
      while (values.length < row) values.push([]);
      const r = values[row - 1] as string[];
      while (r.length <= col) r.push("");
      r[col] = value;
    }
    values.push(...appends.map((r) => [...r]));
  }

  async listSheets(): Promise<string[]> {
    return [...this.sheets.keys()];
  }

  async addSheet(name: string): Promise<void> {
    if (this.sheets.has(name)) throw new Error(`시트 "${name}" 이미 있음`);
    this.sheets.set(name, []);
  }
}

/** A local JSON file { "sheets": { "<name>": string[][] } } standing in for a spreadsheet. */
export class FileProvider implements TableProvider {
  readonly path: string;

  constructor(path: string) {
    this.path = path;
  }

  private async load(): Promise<MemoryProvider> {
    const data = parseJson(await readFile(this.path, "utf8")) as { sheets?: Record<string, string[][]> };
    return new MemoryProvider(data.sheets ?? {});
  }

  async read(sheet: string): Promise<string[][]> {
    return (await this.load()).read(sheet);
  }

  async write(sheet: string, cells: CellWrite[], appends: string[][]): Promise<void> {
    const mem = await this.load();
    await mem.write(sheet, cells, appends);
    await this.save(mem);
  }

  async listSheets(): Promise<string[]> {
    return (await this.load()).listSheets();
  }

  async addSheet(name: string): Promise<void> {
    const mem = await this.load();
    await mem.addSheet(name);
    await this.save(mem);
  }

  private async save(mem: MemoryProvider): Promise<void> {
    await writeFile(this.path, JSON.stringify({ sheets: Object.fromEntries(mem.sheets) }, null, 2) + "\n", "utf8");
  }
}
