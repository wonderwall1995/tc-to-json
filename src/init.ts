import type { Config, Source } from "./config.ts";
import type { CellWrite, TableProvider } from "./provider.ts";

export const FRAGMENT_HEADER = ["ID", "내용"];

export interface TabPlan {
  sheet: string;
  create: boolean;
  /** Header cells to write: the whole template on an empty header row, otherwise only missing columns at the end. */
  cells: CellWrite[];
  added: string[];
  existing: string[];
  /** Why this tab will not be touched. */
  refused?: string;
}

/**
 * Prepare tabs and header rows. Never renames, reorders or deletes a column,
 * and never touches data rows. `sources` must all live in the spreadsheet behind
 * `provider`; the fragment tab is added when `withFragments` (the default spreadsheet).
 */
export async function planInit(cfg: Config, provider: TableProvider, sources: Source[], withFragments: boolean): Promise<TabPlan[]> {
  const tabs = new Set(await provider.listSheets());
  const targets: Array<[string, string[], number]> = sources.map((s) => [s.sheet, cfg.columns, cfg.headerRow]);
  if (withFragments && cfg.fragmentSheet) targets.push([cfg.fragmentSheet, FRAGMENT_HEADER, 1]);

  const plans: TabPlan[] = [];
  for (const [sheet, template, headerRow] of targets) {
    if (!tabs.has(sheet)) {
      plans.push({ sheet, create: true, cells: headerCells(headerRow, 0, template), added: template, existing: [] });
      continue;
    }
    const values = await provider.read(sheet);
    const header = (values[headerRow - 1] ?? []).map((h) => (h ?? "").trim());
    const existing = header.filter((h) => h !== "");
    if (existing.length === 0) {
      const hasData = values.some((row, i) => i !== headerRow - 1 && row.some((c) => (c ?? "").trim() !== ""));
      if (hasData) {
        plans.push({ sheet, create: false, cells: [], added: [], existing, refused: `${headerRow}행(헤더)이 비었는데 다른 행에 값이 있음: 직접 확인 필요` });
      } else {
        plans.push({ sheet, create: false, cells: headerCells(headerRow, 0, template), added: template, existing });
      }
      continue;
    }
    const missing = template.filter((c) => !existing.includes(c));
    const end = header.reduce((last, h, i) => (h !== "" ? i + 1 : last), 0);
    plans.push({ sheet, create: false, cells: headerCells(headerRow, end, missing), added: missing, existing });
  }
  return plans;
}

export async function applyInit(provider: TableProvider, plans: TabPlan[]): Promise<void> {
  for (const p of plans) {
    if (p.refused) continue;
    if (p.create) await provider.addSheet(p.sheet);
    if (p.cells.length > 0) await provider.write(p.sheet, p.cells, []);
  }
}

/**
 * Rename one header cell. Data stays in place; on the next sync the 3-way merge
 * moves the values to the new field name in JSON (the sheet side changed, JSON did not).
 */
export async function planRename(cfg: Config, src: Source, provider: TableProvider, from: string, to: string): Promise<CellWrite> {
  if (to.trim() === "") throw new Error("새 열 이름이 비었음");
  if (from === cfg.idColumn) throw new Error(`ID 열 "${from}"은 이름을 바꿀 수 없음(설정 idColumn과 함께 바꿔야 함)`);
  const header = ((await provider.read(src.sheet))[cfg.headerRow - 1] ?? []).map((h) => (h ?? "").trim());
  const at = header.flatMap((h, i) => (h === from ? [i] : []));
  if (at.length !== 1) throw new Error(at.length === 0 ? `열 "${from}" 없음` : `열 "${from}"이 ${at.length}개`);
  if (header.includes(to)) throw new Error(`열 "${to}"이 이미 있음`);
  return { row: cfg.headerRow, col: at[0] as number, value: to };
}

/**
 * Replace the whole header row with the configured columns, in order.
 * Allowed only while the tab has no data rows: with data, a reorder or rename
 * would silently move values under other names.
 */
export async function planSetHeader(cfg: Config, src: Source, provider: TableProvider): Promise<{ before: string[]; cells: CellWrite[] }> {
  const values = await provider.read(src.sheet);
  const dataRows = values.filter((row, i) => i !== cfg.headerRow - 1 && row.some((c) => (c ?? "").trim() !== ""));
  if (dataRows.length > 0) {
    throw new Error(`데이터가 있는 행 ${dataRows.length}개: 헤더 전체 교체는 빈 시트에서만 가능(열 이름은 rename-column, 순서는 시트에서 직접 이동)`);
  }
  const before = (values[cfg.headerRow - 1] ?? []).map((h) => (h ?? "").trim());
  const cells = headerCells(cfg.headerRow, 0, cfg.columns);
  for (let col = cfg.columns.length; col < before.length; col++) {
    if (before[col] !== "") cells.push({ row: cfg.headerRow, col, value: "" });
  }
  return { before: before.filter((h) => h !== ""), cells };
}

function headerCells(row: number, startCol: number, names: string[]): CellWrite[] {
  return names.map((value, i) => ({ row, col: startCol + i, value }));
}
