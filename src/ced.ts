import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseContext } from "./context.ts";
import { fieldValue, type Fields } from "./model.ts";

/**
 * CED (Context Enrichment Docs) as dbviewer-tagger writes them, copied into
 *   <cedDir>/<제품>/<키>.md   frontmatter: product, keywords, appearsIn ["table.column"], tables, status, updated
 *   <cedDir>/<제품>/<제품>.md the index (no appearsIn), skipped
 * Only read here; this tool never writes CED files.
 */
export interface CedNote {
  product: string;
  /** File stem; what a TC's context "ced" list names. */
  key: string;
  file: string;
  keywords: string[];
  appearsIn: string[];
  tables: string[];
  status: string;
  /** frontmatter `updated` as written (ISO time); "" when absent. */
  updated: string;
}

export interface CedIndex {
  notes: CedNote[];
  issues: string[];
}

/** `key: value` lines between the leading `---` fences. Values are JSON when they parse, text otherwise. */
export function parseFrontmatter(text: string): Record<string, unknown> | undefined {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return undefined;
  const out: Record<string, unknown> = {};
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.trim() === "---") return out;
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!m) continue;
    const raw = (m[2] ?? "").trim();
    try {
      out[m[1]!] = JSON.parse(raw);
    } catch {
      out[m[1]!] = raw;
    }
  }
  return undefined;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Read every product folder under cedDir. A missing folder is an empty index with a notice. */
export async function loadCed(cedDir: string): Promise<CedIndex> {
  const notes: CedNote[] = [];
  const issues: string[] = [];
  let products: string[];
  try {
    products = (await readdir(cedDir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { notes, issues: [`CED 폴더 없음: ${cedDir}`] };
    throw e;
  }
  for (const product of products) {
    const dir = join(cedDir, product);
    const files = (await readdir(dir)).filter((f) => f.endsWith(".md")).sort();
    for (const file of files) {
      const key = file.slice(0, -3);
      if (key === product) continue; // index
      const fm = parseFrontmatter(await readFile(join(dir, file), "utf8"));
      if (!fm) {
        issues.push(`${product}/${file}: frontmatter 없음(건너뜀)`);
        continue;
      }
      if (!Array.isArray(fm.appearsIn)) {
        issues.push(`${product}/${file}: appearsIn 없음(건너뜀)`);
        continue;
      }
      notes.push({
        product,
        key,
        file: `${product}/${file}`,
        keywords: strings(fm.keywords),
        appearsIn: strings(fm.appearsIn),
        tables: strings(fm.tables),
        status: typeof fm.status === "string" ? fm.status : "",
        updated: typeof fm.updated === "string" ? fm.updated : "",
      });
    }
  }
  if (notes.length === 0 && issues.length === 0) issues.push(`CED 노트 없음: ${cedDir}`);
  return { notes, issues };
}

/** A TestCase as the checks see it: a display name (may carry <key>/) and its fields. */
export interface TcRef {
  name: string;
  fields: Fields;
}

/** Notes a context "ced" value names: "키" or "제품/키". */
export function findNotes(index: CedIndex, ref: string): CedNote[] {
  const slash = ref.indexOf("/");
  if (slash > 0) {
    const product = ref.slice(0, slash);
    const key = ref.slice(slash + 1);
    return index.notes.filter((n) => n.product === product && n.key === key);
  }
  return index.notes.filter((n) => n.key === ref);
}

export type FindingKind =
  /** ced key that names no note: a broken reference. */
  | "missing-note"
  /** bare ced key found in more than one product. */
  | "ambiguous-note"
  /** note exists but is not confirmed (e.g. suspended). */
  | "inactive-note"
  /** db column no CED note lists: a candidate, not an error (CED covers confirmed notes only). */
  | "column-not-in-ced"
  /** db column differs from a CED column only by letter case. */
  | "column-case"
  /** context cell is not valid JSON / shape. */
  | "bad-context";

export interface Finding {
  tc: string;
  kind: FindingKind;
  ref: string;
  detail: string;
}

/** Findings that mean a reference is broken (exit code 2), as opposed to notices. */
export const BROKEN: ReadonlySet<FindingKind> = new Set(["missing-note", "bad-context", "column-case"]);

/** Compare every TC's context db/ced lists with the CED notes. */
export function checkRefs(tcs: TcRef[], contextColumn: string, index: CedIndex): Finding[] {
  const columns = new Set(index.notes.flatMap((n) => n.appearsIn));
  const lower = new Map([...columns].map((c) => [c.toLowerCase(), c]));
  const out: Finding[] = [];
  for (const tc of tcs) {
    const ctx = parseContext(fieldValue(tc.fields, contextColumn));
    for (const err of ctx.errors) out.push({ tc: tc.name, kind: "bad-context", ref: "", detail: err });
    if (!ctx.value) continue;
    for (const ref of Array.isArray(ctx.value.ced) ? ctx.value.ced.filter((x): x is string => typeof x === "string") : []) {
      const found = findNotes(index, ref);
      if (found.length === 0) out.push({ tc: tc.name, kind: "missing-note", ref, detail: "CED 노트 없음" });
      else if (found.length > 1) out.push({ tc: tc.name, kind: "ambiguous-note", ref, detail: `여러 제품에 있음: ${found.map((n) => n.product).join(", ")} ("제품/키"로 지정)` });
      for (const n of found) if (n.status !== "confirmed") out.push({ tc: tc.name, kind: "inactive-note", ref, detail: `${n.file} 상태 ${n.status || "(없음)"}` });
    }
    for (const ref of Array.isArray(ctx.value.db) ? ctx.value.db.filter((x): x is string => typeof x === "string") : []) {
      if (columns.has(ref)) continue;
      const near = lower.get(ref.toLowerCase());
      if (near) out.push({ tc: tc.name, kind: "column-case", ref, detail: `CED에는 "${near}"(대소문자 다름)` });
      else out.push({ tc: tc.name, kind: "column-not-in-ced", ref, detail: "어느 CED 노트의 appearsIn에도 없음(누락 후보)" });
    }
  }
  return out;
}

export interface RefHit {
  tc: string;
  /** How the TC reaches the query: its db list, its ced list, or a ced note that lists the column. */
  via: "db" | "ced" | "note-column" | "column-note";
  ref: string;
}

export interface RefsResult {
  query: string;
  /** What the query was read as. */
  as: Array<"column" | "table" | "note">;
  notes: CedNote[];
  hits: RefHit[];
}

/**
 * Reverse lookup: which TCs hang on a column ("table.column"), a table ("table"),
 * or a CED note ("키" or "제품/키").
 * - column: TCs listing it in db, plus TCs naming a note whose appearsIn has it
 * - note:   TCs naming it in ced, plus TCs listing one of its appearsIn columns in db
 */
export function lookupRefs(tcs: TcRef[], contextColumn: string, index: CedIndex, query: string): RefsResult {
  const notes = findNotes(index, query);
  const isColumn = /^[^.\s]+\.[^.\s]+$/.test(query);
  const as: RefsResult["as"] = [];
  if (isColumn) as.push("column");
  else if (!query.includes("/")) as.push("table");
  if (notes.length > 0) as.push("note");

  const noteColumns = new Set(notes.flatMap((n) => n.appearsIn));
  const columnNotes = isColumn ? index.notes.filter((n) => n.appearsIn.includes(query)) : [];
  const hits: RefHit[] = [];
  const seen = new Set<string>();
  const hit = (h: RefHit) => {
    const k = `${h.tc}\u0000${h.via}\u0000${h.ref}`;
    if (!seen.has(k)) {
      seen.add(k);
      hits.push(h);
    }
  };
  for (const tc of tcs) {
    const ctx = parseContext(fieldValue(tc.fields, contextColumn)).value;
    if (!ctx) continue;
    const db = Array.isArray(ctx.db) ? ctx.db.filter((x): x is string => typeof x === "string") : [];
    const ced = Array.isArray(ctx.ced) ? ctx.ced.filter((x): x is string => typeof x === "string") : [];
    for (const ref of db) {
      if (isColumn && ref === query) hit({ tc: tc.name, via: "db", ref });
      if (!isColumn && as.includes("table") && ref.split(".")[0] === query) hit({ tc: tc.name, via: "db", ref });
      if (noteColumns.has(ref)) hit({ tc: tc.name, via: "note-column", ref });
    }
    for (const ref of ced) {
      const named = findNotes(index, ref);
      if (notes.length > 0 && named.some((n) => notes.includes(n))) hit({ tc: tc.name, via: "ced", ref });
      if (columnNotes.length > 0 && named.some((n) => columnNotes.includes(n))) hit({ tc: tc.name, via: "column-note", ref });
    }
  }
  return { query, as, notes, hits };
}
