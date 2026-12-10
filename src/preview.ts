import { fieldValue, type Fields } from "./model.ts";
import type { Plan } from "./sync.ts";

/** One cell of the sheet as it will look after apply. `before` is set when apply writes it. */
export interface PreviewCell {
  value: string;
  before?: string;
}

export type RowStatus = "same" | "update" | "add" | "incoming" | "conflict" | "held" | "delete-requested";

export interface PreviewRow {
  id: string;
  /** 1-based sheet row; null for rows apply will append. */
  rowNumber: number | null;
  status: RowStatus;
  cells: PreviewCell[];
  note?: string;
}

export interface FieldChange {
  field: string;
  before: string;
  after: string;
}

/** A change that comes in from the sheet to the local JSON. */
export interface Incoming {
  id: string;
  kind: "write" | "delete";
  changes: FieldChange[];
}

export interface Preview {
  /** Named sheet columns, in sheet order. */
  headers: string[];
  rows: PreviewRow[];
  incoming: Incoming[];
  conflicts: Plan["merge"]["conflicts"];
  held: Array<{ id: string; reason: string }>;
  issues: string[];
  blockers: string[];
  /** Columns the config expects but the sheet lacks, and sheet columns the config does not know. */
  header: { missing: string[]; unknown: string[] };
  /** JSON deletions and whether they exceed deleteGuard (apply then needs the count). */
  deletes: Plan["deletes"];
  /** Filled cells emptied and whether they exceed clearGuard (apply then needs the count). */
  clears: Plan["clears"];
  counts: { sheetUpdate: number; sheetAdd: number; jsonWrite: number; jsonDelete: number; deleteRequested: number; conflicts: number; held: number };
}

/**
 * The sheet as it will look once the plan is applied, cell by cell,
 * plus what comes back into the JSON. Built from a plan only; reads nothing.
 */
export function buildPreview(plan: Plan, configColumns: string[]): Preview {
  const m = plan.merge;
  const headers = plan.headers.filter((h) => h !== "");
  const updates = new Map(m.sheetUpdate.map((r) => [r.id, r.fields]));
  const conflicted = new Set(m.conflicts.map((c) => c.id));
  const incomingIds = new Set(m.jsonWrite.map((r) => r.id));
  const deleteRequested = new Set(m.sheetDeleteRequested);

  const rows: PreviewRow[] = [...plan.sheetRows.values()]
    .sort((a, b) => a.rowNumber - b.rowNumber)
    .map(({ record, rowNumber }) => {
      const id = record.id;
      const now = record.fields;
      const next = updates.get(id);
      const cells = headers.map((h): PreviewCell => {
        const before = fieldValue(now, h);
        const after = next ? fieldValue(next, h) : before;
        return after === before ? { value: before } : { value: after, before };
      });
      let status: RowStatus = "same";
      let note: string | undefined;
      if (conflicted.has(id)) status = "conflict";
      else if (plan.held.has(id)) {
        status = "held";
        note = plan.held.get(id);
      } else if (deleteRequested.has(id)) status = "delete-requested";
      else if (next) status = "update";
      else if (incomingIds.has(id)) status = "incoming";
      return { id, rowNumber, status, cells, ...(note ? { note } : {}) };
    });
  for (const rec of m.sheetAdd) {
    rows.push({
      id: rec.id,
      rowNumber: null,
      status: "add",
      cells: headers.map((h) => {
        const value = fieldValue(rec.fields, h);
        return value === "" ? { value } : { value, before: "" };
      }),
    });
  }

  const incoming: Incoming[] = [
    ...m.jsonWrite.map((rec) => ({ id: rec.id, kind: "write" as const, changes: diff(plan.local.get(rec.id), rec.fields, headers) })),
    ...m.jsonDelete.map((id) => ({ id, kind: "delete" as const, changes: [] })),
  ];

  return {
    headers,
    rows,
    incoming,
    conflicts: m.conflicts,
    held: [...plan.held].map(([id, reason]) => ({ id, reason })),
    issues: plan.issues,
    blockers: plan.blockers,
    header: { missing: configColumns.filter((c) => !headers.includes(c)), unknown: headers.filter((h) => !configColumns.includes(h)) },
    deletes: plan.deletes,
    clears: plan.clears,
    counts: {
      sheetUpdate: m.sheetUpdate.length,
      sheetAdd: m.sheetAdd.length,
      jsonWrite: m.jsonWrite.length,
      jsonDelete: m.jsonDelete.length,
      deleteRequested: m.sheetDeleteRequested.length,
      conflicts: m.conflicts.length,
      held: plan.held.size,
    },
  };
}

function diff(before: Fields | undefined, after: Fields, headers: string[]): FieldChange[] {
  const keys = [...new Set([...headers, ...Object.keys(before ?? {}), ...Object.keys(after)])];
  return keys
    .map((field) => ({ field, before: fieldValue(before, field), after: fieldValue(after, field) }))
    .filter((c) => c.before !== c.after);
}
