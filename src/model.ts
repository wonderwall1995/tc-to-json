import { createHash } from "node:crypto";

/** Version of the on-disk TC JSON and history line formats. */
export const SCHEMA_VERSION = 1;

/** One TestCase row. Field keys are the sheet header names; values are cell text. */
export type Fields = Record<string, string>;

export interface TcRecord {
  id: string;
  fields: Fields;
}

/** Missing keys and empty cells mean the same thing. */
export function fieldValue(fields: Fields | undefined, key: string): string {
  return fields?.[key] ?? "";
}

/** Drop empty values and sort keys so equal content gives equal text. */
export function canonicalize(fields: Fields): string {
  const keys = Object.keys(fields).filter((k) => fieldValue(fields, k) !== "").sort();
  return JSON.stringify(keys.map((k) => [k, fields[k]]));
}

export function sameFields(a: Fields, b: Fields): boolean {
  return canonicalize(a) === canonicalize(b);
}

export function hashFields(fields: Fields): string {
  return createHash("sha256").update(canonicalize(fields)).digest("hex").slice(0, 16);
}
