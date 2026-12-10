import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { executionColumnsOf, loadConfig, selectSources, sourceLabel, type Config, type Source } from "./config.ts";
import { coverage } from "./coverage.ts";
import { expand, type Fragments } from "./fragments.ts";
import { parseContext } from "./context.ts";
import { changedFields, definitionFields, HistoryStore, restoredFields, type Revision } from "./history.ts";
import { applyInit, planInit, planRename, planSetHeader } from "./init.ts";
import type { Fields } from "./model.ts";
import { FileProvider, type TableProvider } from "./provider.ts";
import { JsonStore, parseJson } from "./store.ts";
import { applySync, duplicateIds, planSync, readFragments, SheetChangedError, SyncBlockedError, type Plan } from "./sync.ts";

const USAGE = `사용법: node src/cli.ts <명령> [--config tc-to-json.config.json] [--source <key>]

  init [--apply]           탭·헤더 준비(없는 탭 생성, 빈 헤더 채움, 빠진 열은 끝에 추가). 기존 열·데이터는 안 건드림
  set-header [--apply]     헤더 행 전체를 설정 columns 순서로 교체(데이터 행이 없을 때만)
  rename-column <옛> <새> [--apply]  시트 헤더 이름 하나 변경(데이터 유지, 다음 sync에서 JSON 키도 따라감)
  sync [--apply]           시트와 JSON을 3-way 병합. 기본은 미리 보기, --apply로 반영
  coverage <축A> <축B>     로컬 JSON을 두 축으로 교차해 빈 칸(누락 후보)을 보여 줌
  show <ID>                TC 하나를 조각(@참조)을 펼쳐 보여 줌 (여러 source에 같은 ID면 <key>/<ID>)
  history <ID> [--rev N]   TC Revision 목록(바뀐 정의 필드), --rev로 한 Revision의 내용
  restore <ID> --rev N [--apply]  JSON의 정의 필드를 Revision N으로 되돌림(실행 값 열은 유지). 시트는 다음 sync가 반영

  --source <key>           sources 중 하나만 대상으로(set-header·rename-column은 source가 여럿이면 필수)`;

/** One provider per spreadsheet, created on first use. */
function providers(cfg: Config): (spreadsheetId?: string) => Promise<TableProvider> {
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

function oneSource(cfg: Config, key?: string): Source {
  const found = selectSources(cfg, key);
  if (found.length !== 1) throw new Error(`source가 ${found.length}개: --source <key>로 하나를 고르세요 (${found.map(sourceLabel).join(", ")})`);
  return found[0] as Source;
}

function printPlan(plan: Plan): void {
  const m = plan.merge;
  const line = (label: string, ids: string[]) => console.log(`${label}: ${ids.length}${ids.length ? `  (${ids.join(", ")})` : ""}`);
  line("시트 수정", m.sheetUpdate.map((r) => r.id));
  line("시트 추가", m.sheetAdd.map((r) => r.id));
  line("JSON 쓰기", m.jsonWrite.map((r) => r.id));
  line("JSON 삭제", m.jsonDelete);
  line("시트 행 삭제 필요(사람이 직접)", m.sheetDeleteRequested);
  console.log(`충돌: ${m.conflicts.length}`);
  for (const c of m.conflicts) {
    if (c.kind === "field") console.log(`  ${c.id}.${c.field}: 기준="${c.base}" JSON="${c.json}" 시트="${c.sheet}"`);
    else console.log(`  ${c.id}: ${c.kind === "deleted-in-sheet-edited-in-json" ? "시트에서 삭제, JSON에서 수정" : "JSON에서 삭제, 시트에서 수정"}`);
  }
  for (const [id, why] of plan.held) console.log(`보류 ${id}: ${why}`);
  for (const i of plan.issues) console.log(`주의 ${i}`);
  for (const b of plan.blockers) console.log(`차단 ${b}`);
}

/** Local JSON of every source. Records are named <key>/<ID> when there is more than one source. */
async function loadRecords(cfg: Config): Promise<Array<{ src: Source; id: string; name: string; fields: Fields }>> {
  const out: Array<{ src: Source; id: string; name: string; fields: Fields }> = [];
  for (const src of cfg.sources) {
    const { records, issues } = await new JsonStore(src.dataDir).readAll();
    issues.forEach((i) => console.log(`주의 JSON[${sourceLabel(src)}]: ${i}`));
    for (const [id, fields] of records) out.push({ src, id, name: cfg.sources.length > 1 ? `${src.key}/${id}` : id, fields });
  }
  return out;
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      config: { type: "string", default: "tc-to-json.config.json" },
      apply: { type: "boolean", default: false },
      source: { type: "string" },
      rev: { type: "string" },
    },
  });
  const [cmd, ...rest] = positionals;
  if (!cmd) {
    console.log(USAGE);
    return 1;
  }
  const cfg = await loadConfig(values.config as string);
  const providerFor = providers(cfg);
  const sourceKey = values.source as string | undefined;
  const multi = cfg.sources.length > 1;
  const preview = () => {
    console.log("미리 보기만 했습니다. 반영하려면 --apply");
    return 0;
  };

  if (cmd === "init") {
    // Group tabs by spreadsheet; the fragment tab belongs to the default one.
    const groups = new Map<string, Source[]>();
    if (!sourceKey) groups.set("", []);
    for (const s of selectSources(cfg, sourceKey)) groups.set(s.spreadsheetId ?? "", [...(groups.get(s.spreadsheetId ?? "") ?? []), s]);
    let refused = false;
    const work: Array<[TableProvider, Awaited<ReturnType<typeof planInit>>]> = [];
    for (const [id, sources] of groups) {
      if (groups.size > 1) console.log(`스프레드시트 ${id === "" ? "(기본)" : id}`);
      const provider = await providerFor(id || undefined);
      const plans = await planInit(cfg, provider, sources, id === "" && !sourceKey);
      for (const p of plans) {
        if (p.refused) console.log(`[${p.sheet}] 건드리지 않음: ${p.refused}`);
        else if (p.create) console.log(`[${p.sheet}] 탭 생성 + 헤더: ${p.added.join(" | ")}`);
        else if (p.added.length === 0) console.log(`[${p.sheet}] 변경 없음 (기존 열: ${p.existing.join(" | ")})`);
        else if (p.existing.length === 0) console.log(`[${p.sheet}] 빈 헤더 채움: ${p.added.join(" | ")}`);
        else console.log(`[${p.sheet}] 끝에 열 추가: ${p.added.join(" | ")}  (기존 열 유지: ${p.existing.join(" | ")})`);
        refused ||= p.refused !== undefined;
      }
      work.push([provider, plans]);
    }
    if (!values.apply) return preview();
    for (const [provider, plans] of work) await applyInit(provider, plans);
    console.log("반영 완료");
    return refused ? 2 : 0;
  }

  if (cmd === "set-header") {
    const src = oneSource(cfg, sourceKey);
    const provider = await providerFor(src.spreadsheetId);
    const { before, cells } = await planSetHeader(cfg, src, provider);
    console.log(`[${src.sheet}] 헤더 교체\n  전: ${before.join(" | ")}\n  후: ${cfg.columns.join(" | ")}`);
    if (!values.apply) return preview();
    await provider.write(src.sheet, cells, []);
    console.log("반영 완료");
    return 0;
  }

  if (cmd === "rename-column") {
    const [from, to] = rest;
    if (!from || !to) {
      console.log(USAGE);
      return 1;
    }
    const src = oneSource(cfg, sourceKey);
    const provider = await providerFor(src.spreadsheetId);
    const cell = await planRename(cfg, src, provider, from, to);
    console.log(`[${src.sheet}] 열 이름 변경: "${from}" → "${to}" (데이터는 그대로)`);
    console.log("설정 파일의 columns·axes·contextColumn에 옛 이름이 있으면 함께 바꾸세요.");
    if (multi) console.log("columns는 모든 source가 함께 쓰므로 다른 source의 탭도 같이 바꿔야 init이 옛 이름 열을 다시 만들지 않습니다.");
    if (!values.apply) return preview();
    await provider.write(src.sheet, [cell], []);
    console.log("반영 완료");
    return 0;
  }

  if (cmd === "sync") {
    // Plan every selected source first, then apply each on its own.
    const planned: Array<{ src: Source; provider: TableProvider; store: JsonStore; plan: Plan }> = [];
    for (const src of selectSources(cfg, sourceKey)) {
      const provider = await providerFor(src.spreadsheetId);
      const store = new JsonStore(src.dataDir);
      const plan = await planSync(cfg, src, provider, store);
      if (multi) console.log(`== [${sourceLabel(src)}] ${src.sheet}`);
      printPlan(plan);
      planned.push({ src, provider, store, plan });
    }

    const idSets: Array<[string, Set<string>]> = planned.map((p) => [sourceLabel(p.src), p.plan.ids]);
    for (const src of cfg.sources.filter((s) => !planned.some((p) => p.src === s))) {
      idSets.push([sourceLabel(src), new Set((await new JsonStore(src.dataDir).readAll()).records.keys())]);
    }
    const dups = duplicateIds(idSets);
    for (const [id, where] of dups) console.log(`주의 ID "${id}"가 여러 source에 있음: ${where.join(", ")} (show는 <key>/${id}로)`);

    const frag = await readFragments(cfg, await providerFor(undefined));
    for (const i of frag.issues) console.log(`주의 ${i}`);

    if (!values.apply) return preview();
    let code = 0;
    for (const { src, provider, store, plan } of planned) {
      const tag = multi ? `[${sourceLabel(src)}] ` : "";
      let revisions: Revision[];
      try {
        revisions = await applySync(cfg, src, provider, store, plan);
      } catch (e) {
        if (e instanceof SyncBlockedError) {
          console.error(`${tag}반영 중단, 아무것도 쓰지 않음: 차단 항목을 먼저 해결하세요.`);
          code = 3;
          continue;
        }
        if (e instanceof SheetChangedError) {
          console.error(`${tag}반영 중단, 아무것도 쓰지 않음: ${e.message}. 다시 실행하세요.`);
          code = 3;
          continue;
        }
        throw e;
      }
      console.log(`${tag}반영 완료`);
      if (revisions.length > 0) console.log(`${tag}이력: ${revisions.map((r) => `${r.id} ${revLabel(r)}`).join(", ")}`);
      if (code === 0 && (plan.merge.conflicts.length > 0 || plan.held.size > 0)) code = 2;
    }
    if (frag.fragments) await new JsonStore(cfg.dataDir).writeJson("fragments.json", Object.fromEntries(frag.fragments));
    return code;
  }

  if (cmd === "coverage") {
    const [a, b] = rest;
    if (!a || !b) {
      console.log(USAGE);
      return 1;
    }
    const all = await loadRecords(cfg);
    const records = new Map(all.filter((r) => !sourceKey || selectSources(cfg, sourceKey).includes(r.src)).map((r) => [r.name, r.fields]));
    const cov = coverage(records, a, b);
    console.log(`${a} × ${b}  (TC ${records.size}개)`);
    for (const va of cov.valuesA) {
      console.log(`  ${va}: ${cov.valuesB.map((vb) => `${vb}=${cov.counts[va]?.[vb]?.length ?? 0}`).join("  ")}`);
    }
    console.log(`빈 칸(누락 후보) ${cov.gaps.length}: ${cov.gaps.map(([x, y]) => `${x}×${y}`).join(", ")}`);
    if (cov.missingAxis.length) console.log(`축 값 없는 TC: ${cov.missingAxis.join(", ")}`);
    return 0;
  }

  if (cmd === "show") {
    const [id] = rest;
    const matches = (await loadRecords(cfg)).filter((r) => r.name === id || r.id === id);
    if (matches.length === 0) {
      console.error(`TC "${id ?? ""}" 없음`);
      return 1;
    }
    if (matches.length > 1) console.log(`"${id}"가 ${matches.length}곳에 있음: ${matches.map((m) => m.name).join(", ")}`);
    let fragments: Fragments = new Map();
    try {
      fragments = new Map(Object.entries(parseJson(await readFile(join(cfg.dataDir, "fragments.json"), "utf8")) as Record<string, string>));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    for (const { src, id: tcId, name, fields } of matches) {
      if (matches.length > 1) console.log(`== ${name}`);
      const last = (await new HistoryStore(src.dataDir).read(tcId)).at(-1);
      console.log(last ? `(TC Revision r${last.rev}, ${last.at}${last.kind === "sync" ? "" : ` ${last.kind}`})` : "(이력 없음: 다음 sync --apply에서 기록)");
      for (const [k, v] of Object.entries(fields)) {
        if (k === cfg.contextColumn) {
          const ctx = parseContext(v);
          console.log(`[${k}]\n${ctx.value ? JSON.stringify(ctx.value, null, 2) : v}${ctx.errors.length ? `\n  (맥락 오류: ${ctx.errors.join("; ")})` : ""}`);
          continue;
        }
        const { text, unknown } = expand(v, fragments);
        console.log(`[${k}]\n${text}${unknown.length ? `\n  (모르는 조각: ${unknown.map((u) => "@" + u).join(", ")})` : ""}`);
      }
    }
    return 0;
  }

  if (cmd === "history" || cmd === "restore") {
    const [id] = rest;
    if (!id) {
      console.log(USAGE);
      return 1;
    }
    const found = await findHistory(cfg, sourceKey, id);
    if (found.length === 0) {
      console.error(`TC "${id}"의 이력 없음 (sync --apply 후 기록됨)`);
      return 1;
    }
    if (found.length > 1) {
      console.error(`"${id}" 이력이 여러 source에 있음: --source <key>로 고르세요 (${found.map((f) => sourceLabel(f.src)).join(", ")})`);
      return 1;
    }
    const { src, tcId, revisions } = found[0]!;
    const revArg = values.rev as string | undefined;
    const chosen = revArg === undefined ? undefined : revisions.find((r) => `${r.rev}` === revArg.replace(/^r/, ""));
    if (revArg !== undefined && !chosen) {
      console.error(`Revision "${revArg}" 없음 (r1~r${revisions.at(-1)!.rev})`);
      return 1;
    }

    if (cmd === "history") {
      if (chosen) {
        console.log(`${tcId} ${revLabel(chosen)} ${chosen.at}`);
        for (const [k, v] of Object.entries(chosen.fields)) console.log(`[${k}]
${v}`);
        return 0;
      }
      console.log(`${tcId}${multi ? ` [${sourceLabel(src)}]` : ""} 이력 ${revisions.length}개 (실행 값 열 제외: ${executionColumnsOf(cfg).join(", ") || "없음"})`);
      let prev: Revision | undefined;
      for (const r of revisions) {
        const changed = prev ? changedFields(prev.fields, r.fields) : [];
        console.log(`  ${revLabel(r)}  ${r.at}${changed.length ? `  바뀐 필드: ${changed.join(", ")}` : ""}`);
        prev = r;
      }
      return 0;
    }

    if (!chosen) {
      console.error("restore는 --rev N이 필요합니다 (history로 목록 확인)");
      return 1;
    }
    if (chosen.kind === "deleted") {
      console.error(`r${chosen.rev}은 삭제 표시라 되돌릴 내용이 없음: 그 앞 Revision을 고르세요`);
      return 1;
    }
    const store = new JsonStore(src.dataDir);
    const local = await store.readAll();
    const unreadable = local.unreadable.find((n) => n === JsonStore.fileName(tcId));
    if (unreadable) {
      console.error(`JSON 파일 ${unreadable}을 읽지 못함: 먼저 고치세요`);
      return 3;
    }
    const current = local.records.get(tcId);
    const next = restoredFields(current, chosen, executionColumnsOf(cfg));
    const changed = changedFields(current ?? {}, next);
    console.log(`${tcId}: JSON을 r${chosen.rev}의 정의로 되돌림${current ? "" : " (JSON 없음: 새로 만듦)"}`);
    if (changed.length === 0) {
      console.log("변경 없음: 지금 JSON의 정의가 이미 같음");
      return 0;
    }
    for (const k of changed) console.log(`[${k}]
  전: ${JSON.stringify(current?.[k] ?? "")}
  후: ${JSON.stringify(next[k] ?? "")}`);
    if (!values.apply) return preview();
    await store.write(tcId, next);
    const made = await new HistoryStore(src.dataDir).append({ kind: "restore", from: chosen.rev, fields: definitionFields(next, executionColumnsOf(cfg)) }, tcId);
    console.log(`반영 완료: JSON 저장, 이력 ${revLabel(made)}. 시트에는 다음 sync --apply가 반영합니다(시트도 그사이 바뀌었으면 충돌로 보고).`);
    return 0;
  }

  console.log(USAGE);
  return 1;
}

function revLabel(r: Revision): string {
  if (r.kind === "deleted") return `r${r.rev} 삭제`;
  if (r.kind === "restore") return `r${r.rev} 복원(r${r.from})`;
  const via = { json: "JSON", sheet: "시트", both: "양쪽", baseline: "기준" }[r.via ?? "both"];
  return `r${r.rev}(${via})`;
}

/** History of an ID in the selected sources. Accepts <key>/<ID>. */
async function findHistory(cfg: Config, sourceKey: string | undefined, name: string): Promise<Array<{ src: Source; tcId: string; revisions: Revision[] }>> {
  const out: Array<{ src: Source; tcId: string; revisions: Revision[] }> = [];
  for (const src of selectSources(cfg, sourceKey)) {
    const tcId = src.key !== "" && name.startsWith(`${src.key}/`) ? name.slice(src.key.length + 1) : name;
    const revisions = await new HistoryStore(src.dataDir).read(tcId);
    if (revisions.length > 0) out.push({ src, tcId, revisions });
  }
  return out;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error((e as Error).message);
    process.exit(1);
  },
);
