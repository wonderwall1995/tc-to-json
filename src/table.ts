import type { Fields, TcRecord } from "./model.ts";
import { fieldValue } from "./model.ts";

export interface SheetRow {
  record: TcRecord;
  /** 1-based sheet row number. */
  rowNumber: number;
}

export interface ParsedTable {
  headers: string[];
  rows: Map<string, SheetRow>;
  issues: string[];
}

/**
 * Turn raw sheet values into records keyed by the ID column.
 * Rows without an ID and duplicate IDs are reported, never guessed.
 */
export function parseTable(values: string[][], idColumn: string, headerRow = 1): ParsedTable {
  const issues: string[] = [];
  const headers = (values[headerRow - 1] ?? []).map((h) => h.trim());
  const rows = new Map<string, SheetRow>();

  const seen = new Set<string>();
  for (const h of headers) {
    if (h === "") continue;
    if (seen.has(h)) issues.push(`중복 헤더: "${h}"`);
    seen.add(h);
  }
  const idIndex = headers.indexOf(idColumn);
  if (idIndex < 0) {
    issues.push(`ID 열 "${idColumn}"이 헤더에 없음`);
    return { headers, rows, issues };
  }

  for (let i = headerRow; i < values.length; i++) {
    const cells = values[i] ?? [];
    const rowNumber = i + 1;
    if (cells.every((c) => (c ?? "").trim() === "")) continue;
    const id = (cells[idIndex] ?? "").trim();
    if (id === "") {
      issues.push(`${rowNumber}행: ID 없음(동기화 제외)`);
      continue;
    }
    if (rows.has(id)) {
      issues.push(`${rowNumber}행: 중복 ID "${id}"(첫 행만 사용)`);
      continue;
    }
    const fields: Fields = {};
    headers.forEach((h, c) => {
      if (h !== "") fields[h] = cells[c] ?? "";
    });
    rows.set(id, { record: { id, fields }, rowNumber });
  }
  return { headers, rows, issues };
}

/** Cell values for a record in header order. */
export function recordToCells(headers: string[], fields: Fields): string[] {
  return headers.map((h) => (h === "" ? "" : fieldValue(fields, h)));
}

/** Field keys with a value that the sheet has no column for. */
export function unknownColumns(headers: string[], fields: Fields): string[] {
  const known = new Set(headers);
  return Object.keys(fields).filter((k) => !known.has(k) && fieldValue(fields, k) !== "");
}
