import type { Fields, TcRecord } from "./model.ts";
import { fieldValue, sameFields } from "./model.ts";

export type Side = Map<string, Fields>;

export type Conflict =
  | { id: string; kind: "field"; field: string; base: string; json: string; sheet: string }
  | { id: string; kind: "deleted-in-sheet-edited-in-json" }
  | { id: string; kind: "deleted-in-json-edited-in-sheet" };

export interface MergeResult {
  /** Rows to change in the sheet (existing IDs). */
  sheetUpdate: TcRecord[];
  /** Rows to append to the sheet (new IDs from JSON). */
  sheetAdd: TcRecord[];
  /** JSON was deleted but the sheet row is unchanged: a person must delete the row. */
  sheetDeleteRequested: string[];
  jsonWrite: TcRecord[];
  jsonDelete: string[];
  conflicts: Conflict[];
  /** Base after a successful apply. IDs held by a conflict keep their old base. */
  nextBase: Side;
}

/**
 * Field-level 3-way merge between the last synced state (base),
 * the JSON files and the sheet. A field changed differently on both sides
 * is a conflict, and the whole record is left untouched on both sides.
 */
export function merge3(base: Side, json: Side, sheet: Side): MergeResult {
  const r: MergeResult = {
    sheetUpdate: [],
    sheetAdd: [],
    sheetDeleteRequested: [],
    jsonWrite: [],
    jsonDelete: [],
    conflicts: [],
    nextBase: new Map(),
  };
  const ids = new Set([...base.keys(), ...json.keys(), ...sheet.keys()]);

  for (const id of [...ids].sort()) {
    const b = base.get(id);
    const j = json.get(id);
    const s = sheet.get(id);
    const keepBase = () => {
      if (b) r.nextBase.set(id, b);
    };

    if (j && s) {
      const keys = new Set([...Object.keys(b ?? {}), ...Object.keys(j), ...Object.keys(s)]);
      const merged: Fields = {};
      const conflicts: Conflict[] = [];
      for (const k of keys) {
        const bv = fieldValue(b, k);
        const jv = fieldValue(j, k);
        const sv = fieldValue(s, k);
        if (jv === sv || jv === bv) merged[k] = sv;
        else if (sv === bv) merged[k] = jv;
        else conflicts.push({ id, kind: "field", field: k, base: bv, json: jv, sheet: sv });
      }
      if (conflicts.length > 0) {
        r.conflicts.push(...conflicts);
        keepBase();
        continue;
      }
      if (!sameFields(merged, s)) r.sheetUpdate.push({ id, fields: merged });
      if (!sameFields(merged, j)) r.jsonWrite.push({ id, fields: merged });
      r.nextBase.set(id, merged);
    } else if (j && !s) {
      if (!b) {
        r.sheetAdd.push({ id, fields: j });
        r.nextBase.set(id, j);
      } else if (sameFields(j, b)) {
        r.jsonDelete.push(id);
      } else {
        r.conflicts.push({ id, kind: "deleted-in-sheet-edited-in-json" });
        keepBase();
      }
    } else if (!j && s) {
      if (!b) {
        r.jsonWrite.push({ id, fields: s });
        r.nextBase.set(id, s);
      } else if (sameFields(s, b)) {
        r.sheetDeleteRequested.push(id);
        keepBase();
      } else {
        r.conflicts.push({ id, kind: "deleted-in-json-edited-in-sheet" });
        keepBase();
      }
    }
    // Deleted on both sides: dropped from base.
  }
  return r;
}
