import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { executionColumnsOf, loadConfig, rulesTarget, selectSources, sourceLabel, type Config, type Source } from "./config.ts";
import {
  candidatesFor,
  CHANGE_LABEL,
  classify,
  evaluate,
  gitUserName,
  IMPACT_LABEL,
  IMPACT_ORDER,
  impactOf,
  linkTc,
  linkText,
  loadRules,
  parseAnswers,
  parseChangeKind,
  pendingChanges,
  reviewTc,
  unlinkTc,
  type RuleIndex,
  type TcImpact,
} from "./rules.ts";
import { BROKEN, checkRefs, loadCed, lookupRefs } from "./ced.ts";
import { checkDeclaration, coverage, readNotApplicable, setNotApplicable } from "./coverage.ts";
import { conflictText, diagnose, summarize, type Health } from "./health.ts";
import { expand, type Fragments } from "./fragments.ts";
import { isDeprecated, parseContext, requirementsOf } from "./context.ts";
import { buildPacket, parseDraftAnswers, scoreDrafts, VERDICT_LABEL, type DraftScore } from "./drafting.ts";
import { anchorDrafts, approve, blockers, KIND_LABEL, ProposalStore, reject, type Proposal } from "./proposals.ts";
import { applyRestore, changedFields, HistoryStore, planRestore, type RestorePlan, type Revision } from "./history.ts";
import { applyInit, planInit, planRename, planSetHeader } from "./init.ts";
import type { Fields } from "./model.ts";
import type { TableProvider } from "./provider.ts";
import { providers } from "./providers.ts";
import { JsonStore, parseJson } from "./store.ts";
import { applySync, duplicateIds, LocalChangedError, MassClearError, MassDeleteError, planSync, readFragments, SheetChangedError, SyncBlockedError, type Plan } from "./sync.ts";

const USAGE = `사용법: node src/cli.ts <명령> [--config tc-to-json.config.json] [--source <key>]

  init [--apply]           탭·헤더 준비(없는 탭 생성, 빈 헤더 채움, 빠진 열은 끝에 추가). 기존 열·데이터는 안 건드림
  set-header [--apply]     헤더 행 전체를 설정 columns 순서로 교체(데이터 행이 없을 때만)
  rename-column <옛> <새> [--apply]  시트 헤더 이름 하나 변경(데이터 유지, 다음 sync에서 JSON 키도 따라감)
  sync [--apply] [--allow-deletes N]  시트와 JSON을 3-way 병합. 기본은 미리 보기, --apply로 반영.
                           JSON 삭제가 deleteGuard(기본 5)보다 많으면 삭제 개수 N을 그대로 줘야 반영
             [--allow-clears N]  채워진 칸을 비우는 수가 clearGuard(기본 5)보다 많으면 비우기 개수 N을 그대로 줘야 반영
  coverage <축A> <축B>     로컬 JSON을 두 축으로 교차해 칸을 적용 대상·누락 후보·적용 대상 아님으로 나눔(DEPRECATED TC는 세지 않음)
  not-applicable <축A> <축B> <값A> <값B> [--reason 이유] [--remove]
                           한 칸을 '적용 대상 아님'으로 지정·해제(<dataDir>/coverage.json, Git 포함)
  ced-check                맥락 열의 db·ced 참조를 ced/ 노트와 대조(없는 노트·CED에 없는 컬럼·보류 노트)
  refs <컬럼|테이블|노트>   역조회: table.column·table·CED 키(또는 제품/키)에 걸린 TC(직접·노트 경유)
  health [--sheet] [--all] TC 품질 상태 진단(DEPRECATED·BROKEN·CONFLICTED·STALE·UNVERIFIED·VALID). Pass/Fail과 별개.
                           --sheet: 시트를 읽어 충돌까지(쓰지 않음), --all: VALID도 나열. BROKEN·CONFLICTED가 있으면 종료 코드 2
  show <ID>                TC 하나를 조각(@참조)을 펼쳐 보여 줌 (여러 source에 같은 ID면 <key>/<ID>)
  history <ID> [--rev N]   TC Revision 목록(바뀐 정의 필드), --rev로 한 Revision의 내용
  serve [--port 4317] [--dev]  로컬 대시보드(--dev: UI 검사기 포함)(127.0.0.1): 행·JSON 보기, JSON 편집, Preview, 적용, 이력·restore, 탭 등록·해제, 탭·헤더 준비
  restore <ID> --rev N [--apply]  JSON의 정의 필드를 Revision N으로 되돌림(실행 값 열은 유지). 시트는 다음 sync가 반영

규칙(설정 rules: 규칙 탭, sync·init이 함께 다룸. 규칙 버전 = 규칙 행의 Revision)
  rules                    규칙 목록·현재 버전·내용 변경과 분류(의미 변경/표현만 수정/분류 필요)
  classify <규칙> <rN> <의미|표현> [--by 이름]  내용 변경 하나를 분류(<dataDir>/rules/classifications.json)
  impact [--all]           다시 볼 TC(의미 변경된 규칙에 연결, 검토 버전이 뒤처짐)·분류 대기·연결 오류·연결 없음.
                           --all: 최신 TC도 나열. 연결 오류가 있으면 종료 코드 2
  link <TC> <규칙> [--remove] [--apply] [--by 이름]  맥락 requirements에 규칙 연결(현재 버전으로 검토 표시)·해제
  review <TC> [--rule 규칙] [--apply] [--by 이름]  '변경 없음' 확인: 연결의 검토 버전을 현재 버전으로(맥락 변경이라 TC Revision이 오름)
  link-candidates [--min 0.3] [--all]  규칙 내용과 TC 내용의 키워드 일치로 연결 후보(LLM 없음, 승인은 link). --all: 연결 있는 TC도
  rules-eval <정답표.json> [--min 0.3]  정답표 대비 연결 기반 영향 식별의 맞힘·누락·오탐과 연결 후보 재현율(기준선)

수정안(<Suite dataDir>/proposals/, 사람·Claude·Codex가 쓴 초안을 고정해 두고 통째로 승인·거절)
  propose <초안.json> [--apply]  초안(객체 또는 배열: tc·kind·author·changes[{field, after, reason}]·rules·kept·changed·undecidedReason)에
                           지금 TC의 Revision·내용 해시·before와 규칙 버전을 채워 수정안으로 저장. kind: modify·add·deprecate·no-change·undecided
  proposals [--all]        열린 수정안과 지금 적용 가능한지(--all: 적용·거절된 것도)
  approve <수정안 ID> [--apply] [--by 이름]  통째 승인 = 로컬 JSON에 반영(규칙 검토 버전도 갱신). 수정안 이후 TC·규칙이 바뀌었으면 거부
  reject <수정안 ID> [--reason 메모] [--by 이름]  거절(JSON은 그대로)
  draft-context [--all] [--min 0.3] [--out 파일]  초안 작성 묶음(JSON): 다시 볼 TC·분류 대기·바뀐 규칙의 키워드 후보 TC
                           (--all: 살아 있는 TC 전부)와 바뀐 규칙의 변경 전후, 초안 형식. 맥락·실행 값 열은 빼고 내보냄. LLM을 부르지 않음
  proposals-eval <정답표.json> <초안.json>  초안을 정답표 accept(필드별 포함·제외 문구)로 채점: 맞음·틀린 수정·놓침·판단 보류·불필요한 변경

  --source <key>           sources 중 하나만 대상으로(set-header·rename-column은 source가 여럿이면 필수)
  --by <이름>              검토자 이름(기본: 설정 파일 폴더의 Git user.name)`;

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
  if (plan.deletes.needsConfirm) {
    console.log(`확인 필요 JSON ${plan.deletes.count}개 삭제 예정(기준 ${plan.deletes.limit}개 초과). 시트에서 지운 게 맞으면 --allow-deletes ${plan.deletes.count}`);
  }
  if (plan.clears.needsConfirm) {
    console.log(`확인 필요 채워진 칸 ${plan.clears.count}개를 비울 예정(기준 ${plan.clears.limit}개 초과). 의도한 게 맞으면 --allow-clears ${plan.clears.count}`);
    const byField = new Map<string, string[]>();
    for (const c of plan.clears.cells) byField.set(`${c.side === "sheet" ? "시트" : "JSON"} ${c.field}`, [...(byField.get(`${c.side === "sheet" ? "시트" : "JSON"} ${c.field}`) ?? []), c.id]);
    for (const [k, ids] of byField) console.log(`  ${k}: ${ids.length}개 (${ids.join(", ")})`);
  }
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
      port: { type: "string", default: "4317" },
      dev: { type: "boolean", default: false },
      sheet: { type: "boolean", default: false },
      all: { type: "boolean", default: false },
      reason: { type: "string" },
      remove: { type: "boolean", default: false },
      "allow-deletes": { type: "string" },
      "allow-clears": { type: "string" },
      by: { type: "string" },
      rule: { type: "string" },
      min: { type: "string" },
      out: { type: "string" },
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
    const rt = sourceKey ? undefined : rulesTarget(cfg);
    if (rt) {
      const provider = await providerFor(rt.src.spreadsheetId);
      const plans = await planInit(rt.cfg, provider, [rt.src], false);
      for (const p of plans) {
        if (p.refused) console.log(`[${p.sheet}] (규칙) 건드리지 않음: ${p.refused}`);
        else if (p.added.length === 0) console.log(`[${p.sheet}] (규칙) 변경 없음 (기존 열: ${p.existing.join(" | ")})`);
        else console.log(`[${p.sheet}] (규칙) ${p.create ? "탭 생성 + 헤더" : "열 추가"}: ${p.added.join(" | ")}`);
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
    const planned: Array<{ scfg: Config; src: Source; label: string; provider: TableProvider; store: JsonStore; plan: Plan }> = [];
    for (const src of selectSources(cfg, sourceKey)) {
      const provider = await providerFor(src.spreadsheetId);
      const store = new JsonStore(src.dataDir);
      const plan = await planSync(cfg, src, provider, store);
      if (multi) console.log(`== [${sourceLabel(src)}] ${src.sheet}`);
      printPlan(plan);
      planned.push({ scfg: cfg, src, label: sourceLabel(src), provider, store, plan });
    }
    // The rule tab syncs with every run that is not limited to one source.
    const rt = sourceKey ? undefined : rulesTarget(cfg);
    if (rt) {
      const provider = await providerFor(rt.src.spreadsheetId);
      const store = new JsonStore(rt.src.dataDir);
      const plan = await planSync(rt.cfg, rt.src, provider, store);
      console.log(`== [규칙] ${rt.src.sheet}`);
      printPlan(plan);
      planned.push({ scfg: rt.cfg, src: rt.src, label: "규칙", provider, store, plan });
    }

    const idSets: Array<[string, Set<string>]> = planned.filter((p) => p.scfg === cfg).map((p) => [sourceLabel(p.src), p.plan.ids]);
    for (const src of cfg.sources.filter((s) => !planned.some((p) => p.src === s))) {
      idSets.push([sourceLabel(src), new Set((await new JsonStore(src.dataDir).readAll()).records.keys())]);
    }
    const dups = duplicateIds(idSets);
    for (const [id, where] of dups) console.log(`주의 ID "${id}"가 여러 source에 있음: ${where.join(", ")} (show는 <key>/${id}로)`);

    const frag = await readFragments(cfg, await providerFor(undefined));
    for (const i of frag.issues) console.log(`주의 ${i}`);

    if (!values.apply) return preview();
    const rawAllow = values["allow-deletes"] as string | undefined;
    const allowDeletes = rawAllow === undefined ? undefined : Number(rawAllow);
    if (allowDeletes !== undefined && !(Number.isInteger(allowDeletes) && allowDeletes >= 0)) throw new Error(`--allow-deletes ${rawAllow}: 0 이상 정수`);
    const rawClears = values["allow-clears"] as string | undefined;
    const allowClears = rawClears === undefined ? undefined : Number(rawClears);
    if (allowClears !== undefined && !(Number.isInteger(allowClears) && allowClears >= 0)) throw new Error(`--allow-clears ${rawClears}: 0 이상 정수`);
    let code = 0;
    for (const { scfg, src, label, provider, store, plan } of planned) {
      const tag = multi || scfg !== cfg ? `[${label}] ` : "";
      let revisions: Revision[];
      try {
        revisions = await applySync(scfg, src, provider, store, plan, { allowDeletes, allowClears });
      } catch (e) {
        if (e instanceof SyncBlockedError) {
          console.error(`${tag}반영 중단, 아무것도 쓰지 않음: 차단 항목을 먼저 해결하세요.`);
          code = 3;
          continue;
        }
        if (e instanceof MassDeleteError || e instanceof MassClearError) {
          console.error(`${tag}반영 중단, 아무것도 쓰지 않음: ${e.message}`);
          code = 3;
          continue;
        }
        if (e instanceof SheetChangedError || e instanceof LocalChangedError) {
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
    if (cfg.rules) {
      const pending = pendingChanges(await loadRules(cfg.rules));
      if (pending.length) console.log(`규칙 내용 변경 ${pending.length}건 분류 필요: ${pending.map((c) => `${c.rule} r${c.rev}`).join(", ")} (rules로 확인, classify로 분류)`);
    }
    return code;
  }

  if (cmd === "rules") {
    const index = await requireRules(cfg);
    console.log(`규칙 ${index.rules.size}개 (내용 열: ${index.contentColumns.join(", ")})`);
    for (const r of [...index.rules.values()].sort((a, b) => a.id.localeCompare(b.id))) {
      console.log(`${r.id}  ${r.rev === 0 ? "버전 없음" : `r${r.rev}`}${r.deleted ? " 삭제됨" : ""}  ${index.contentColumns.map((c) => r.fields[c] ?? "").join(" / ")}`);
      for (const c of r.changes) {
        if (c.type === "deleted") {
          console.log(`  r${c.rev} 삭제 (${c.at})`);
          continue;
        }
        console.log(`  r${c.rev} ${c.kind ? `${CHANGE_LABEL[c.kind]}${c.by ? ` (${c.by})` : ""}` : "분류 필요"}  ${c.at}`);
        for (const col of index.contentColumns) {
          if ((c.before[col] ?? "") !== (c.after[col] ?? "")) console.log(`    [${col}] ${JSON.stringify(c.before[col] ?? "")} → ${JSON.stringify(c.after[col] ?? "")}`);
        }
      }
    }
    for (const i of index.issues) console.log(`주의 ${i}`);
    const pending = pendingChanges(index);
    if (pending.length) console.log(`분류 필요 ${pending.length}건: classify <규칙> <rN> <의미|표현>`);
    return 0;
  }

  if (cmd === "classify") {
    const [ruleId, revArg, kindArg] = rest;
    const kind = parseChangeKind(kindArg ?? "");
    const rev = Number((revArg ?? "").replace(/^r/, ""));
    if (!ruleId || !Number.isInteger(rev) || !kind) {
      console.log(USAGE);
      return 1;
    }
    const index = await requireRules(cfg);
    const by = await reviewer(values.by as string | undefined, values.config as string);
    const c = await classify(cfg.rules!, index, ruleId, rev, kind, by);
    console.log(`분류: ${c.rule} r${c.rev} ${CHANGE_LABEL[c.kind]} (${c.by}, ${c.at})${c.kind === "meaning" ? ". 연결된 TC는 impact에서 '다시 볼 TC'로 보임" : ""}`);
    return 0;
  }

  if (cmd === "impact") {
    const index = await requireRules(cfg);
    const contextColumn = requireContext(cfg);
    const impacts = (await loadRecords(cfg)).filter((r) => !sourceKey || selectSources(cfg, sourceKey).includes(r.src)).map((r) => impactOf(r.name, r.fields, contextColumn, index));
    printImpacts(impacts, values.all as boolean);
    for (const i of index.issues) console.log(`주의 ${i}`);
    const pending = pendingChanges(index);
    if (pending.length) console.log(`분류 필요 규칙 변경: ${pending.map((c) => `${c.rule} r${c.rev}`).join(", ")} (classify로 분류하면 영향이 정해짐)`);
    return impacts.some((i) => i.state === "broken") ? 2 : 0;
  }

  if (cmd === "link" || cmd === "review") {
    const [tcName, ruleArg] = rest;
    if (!tcName || (cmd === "link" && !ruleArg)) {
      console.log(USAGE);
      return 1;
    }
    const index = await requireRules(cfg);
    const contextColumn = requireContext(cfg);
    const matches = (await loadRecords(cfg)).filter((r) => (r.name === tcName || r.id === tcName) && (!sourceKey || selectSources(cfg, sourceKey).includes(r.src)));
    if (matches.length !== 1) {
      console.error(matches.length === 0 ? `TC "${tcName}" 없음` : `"${tcName}"가 여러 곳에 있음: ${matches.map((m) => m.name).join(", ")} (<key>/<ID>로)`);
      return 1;
    }
    const tc = matches[0]!;
    const by = await reviewer(values.by as string | undefined, values.config as string);
    let next: Fields;
    if (cmd === "link") {
      next = values.remove ? unlinkTc(tc.fields, contextColumn, ruleArg!) : linkTc(tc.fields, contextColumn, index, ruleArg!, by);
      console.log(`${tc.name}: 규칙 ${ruleArg} ${values.remove ? "연결 해제" : `연결(r${index.rules.get(ruleArg!)!.rev} 검토, ${by})`}`);
    } else {
      const r = reviewTc(tc.fields, contextColumn, index, by, undefined, values.rule as string | undefined);
      for (const u of r.updated) console.log(`${tc.name}: 규칙 ${u.rule} 검토 버전 r${u.from} → r${u.to} (변경 없음 확인, ${by})`);
      for (const s of r.skipped) console.log(`${tc.name}: 규칙 ${s.rule} 건너뜀: ${s.why}`);
      if (r.updated.length === 0) {
        console.log("올릴 검토 버전 없음");
        return r.skipped.length ? 2 : 0;
      }
      next = r.fields;
    }
    console.log(`[${contextColumn}]\n  전: ${tc.fields[contextColumn] ?? ""}\n  후: ${next[contextColumn] ?? ""}`);
    if (!values.apply) return preview();
    await new JsonStore(tc.src.dataDir).write(tc.id, next);
    console.log("JSON 저장. 시트에는 다음 sync --apply가 반영합니다(맥락 열 변경이라 TC Revision이 오름).");
    return 0;
  }

  if (cmd === "propose") {
    const [draftPath] = rest;
    if (!draftPath) {
      console.log(USAGE);
      return 1;
    }
    const src = oneSource(cfg, sourceKey);
    const ctx = { cfg, src, rules: cfg.rules ? await loadRules(cfg.rules) : undefined };
    const { proposals, errors } = await anchorDrafts(ctx, parseJson(await readFile(draftPath, "utf8")));
    for (const p of proposals) printProposal(p, []);
    for (const e of errors) console.log(`거절 초안 #${e.index + 1} (${e.tc}): ${e.error}`);
    console.log(`수정안 ${proposals.length}개${errors.length ? ` · 만들지 못한 초안 ${errors.length}개` : ""}`);
    if (!values.apply) return preview();
    const store = new ProposalStore(src.dataDir);
    for (const p of proposals) await store.write(p);
    console.log(`저장: ${store.dir} (${proposals.map((p) => p.id).join(", ")})`);
    return errors.length ? 2 : 0;
  }

  if (cmd === "proposals" || cmd === "approve" || cmd === "reject") {
    const rules = cfg.rules ? await loadRules(cfg.rules) : undefined;
    const found: Array<{ src: Source; p: Proposal }> = [];
    for (const src of selectSources(cfg, sourceKey)) {
      const { proposals, issues } = await new ProposalStore(src.dataDir).list();
      issues.forEach((i) => console.log(`주의 [${sourceLabel(src)}] ${i}`));
      for (const p of proposals) found.push({ src, p });
    }
    if (cmd === "proposals") {
      const shown = found.filter((f) => values.all || f.p.status === "open");
      console.log(`수정안 ${shown.length}개${values.all ? "" : " (열린 것만: --all로 전부)"}`);
      for (const { src, p } of shown) {
        if (multi) console.log(`[${sourceLabel(src)}]`);
        printProposal(p, p.status === "open" ? await blockers({ cfg, src, rules }, p) : []);
      }
      return 0;
    }
    const [pid] = rest;
    const hit = found.filter((f) => f.p.id === pid);
    if (!pid || hit.length !== 1) {
      console.error(pid ? `수정안 "${pid}" ${hit.length === 0 ? "없음" : "이 여러 Suite에 있음(--source)"}` : USAGE);
      return 1;
    }
    const { src, p } = hit[0]!;
    const ctx = { cfg, src, rules };
    const by = await reviewer(values.by as string | undefined, values.config as string);
    if (cmd === "reject") {
      await reject(ctx, p, by, (values.reason as string | undefined) ?? "");
      console.log(`거절: ${p.id} (${p.tc}). JSON은 그대로입니다.`);
      return 0;
    }
    const stop = await blockers(ctx, p);
    printProposal(p, stop);
    if (stop.length) return 3;
    if (!values.apply) return preview();
    const done = await approve(ctx, p, by);
    console.log(`승인·반영: ${done.proposal.id} → JSON ${p.tc}. 시트에는 다음 sync --apply가 반영합니다.`);
    return 0;
  }

  if (cmd === "draft-context" || cmd === "proposals-eval") {
    const src = oneSource(cfg, sourceKey);
    const { records, issues } = await new JsonStore(src.dataDir).readAll();
    issues.forEach((i) => console.error(`주의 JSON[${sourceLabel(src)}]: ${i}`));
    if (cmd === "draft-context") {
      const min = values.min === undefined ? undefined : Number(values.min);
      if (min !== undefined && !(min >= 0 && min <= 1)) throw new Error(`--min ${values.min as string}: 0~1 사이 수`);
      const packet = buildPacket(cfg, await requireRules(cfg), [...records].map(([name, fields]) => ({ name, fields })), { all: values.all as boolean, min });
      const text = JSON.stringify(packet, null, 2) + "\n";
      const summary = `묶음: TC ${packet.tcs.length}개 · 규칙 ${packet.rules.length}개 · ${Buffer.byteLength(text)}바이트 (맥락·실행 값 열 제외)`;
      if (values.out === undefined) {
        process.stdout.write(text);
        console.error(summary);
        return 0;
      }
      await writeFile(values.out as string, text, { encoding: "utf8", flag: "wx" }).catch((e: NodeJS.ErrnoException) => {
        throw new Error(e.code === "EEXIST" ? `${values.out as string}: 이미 있음(덮어쓰지 않음)` : e.message);
      });
      console.log(`${summary} → ${values.out as string}`);
      return 0;
    }
    const [answersPath, draftPath] = rest;
    if (!answersPath || !draftPath) {
      console.log(USAGE);
      return 1;
    }
    const answers = parseDraftAnswers(parseJson(await readFile(answersPath, "utf8")));
    printDraftScore(scoreDrafts(answers, parseJson(await readFile(draftPath, "utf8")), records));
    return 0;
  }

  if (cmd === "link-candidates" || cmd === "rules-eval") {
    const index = await requireRules(cfg);
    const contextColumn = requireContext(cfg);
    const min = values.min === undefined ? undefined : Number(values.min);
    if (min !== undefined && !(min >= 0 && min <= 1)) throw new Error(`--min ${values.min as string}: 0~1 사이 수`);
    const records = (await loadRecords(cfg)).filter((r) => !sourceKey || selectSources(cfg, sourceKey).includes(r.src));
    const { candidates, links } = candidatesFor(cfg, contextColumn, index, records, min);
    if (cmd === "link-candidates") {
      const linked = new Set(records.filter((r) => requirementsOf(parseContext(r.fields[contextColumn] ?? "").value).length > 0).map((r) => r.name));
      const shown = candidates.filter((c) => values.all || !linked.has(c.tc));
      console.log(`연결 후보 ${shown.length}개 (키워드 일치, 점수 ${min ?? 0.3} 이상, TC당 최대 3개${values.all ? "" : ", 연결 없는 TC만: --all로 전부"})`);
      for (const c of shown) console.log(`  ${c.tc} → ${c.rule}  ${c.score.toFixed(2)}  (${c.shared.slice(0, 8).join(" ")})`);
      const weak = links.filter((l) => l.score < (min ?? 0.3) / 2);
      for (const l of weak) console.log(`주의 ${l.tc} → ${l.rule} 연결의 키워드 일치가 낮음(${l.score.toFixed(2)}): 잘못 연결인지 확인`);
      console.log("승인: link <TC> <규칙> --apply");
      return 0;
    }
    const [answersPath] = rest;
    if (!answersPath) {
      console.log(USAGE);
      return 1;
    }
    const answers = parseAnswers(parseJson(await readFile(answersPath, "utf8")));
    const impacts = records.map((r) => impactOf(r.name, r.fields, contextColumn, index));
    printEvaluation(evaluate(impacts, answers, candidates));
    return 0;
  }

  if (cmd === "coverage") {
    const [a, b] = rest;
    if (!a || !b) {
      console.log(USAGE);
      return 1;
    }
    const all = (await loadRecords(cfg)).filter((r) => !sourceKey || selectSources(cfg, sourceKey).includes(r.src));
    const records = new Map(all.map((r) => [r.name, r.fields]));
    const deprecated = new Set(cfg.contextColumn ? all.filter((r) => isDeprecated(r.fields[cfg.contextColumn!] ?? "")).map((r) => r.name) : []);
    const cov = coverage(records, a, b, undefined, undefined, { deprecated, notApplicable: await readNotApplicable(cfg.dataDir) });
    console.log(`${a} × ${b}  (TC ${records.size}개${deprecated.size ? `, DEPRECATED ${deprecated.size}개는 세지 않음` : ""})`);
    const mark = { covered: "", gap: "?", "not-applicable": "-" };
    for (const va of cov.valuesA) {
      console.log(`  ${va}: ${cov.cells.filter((c) => c.a === va).map((c) => `${c.b}=${c.kind === "not-applicable" ? "N/A" : `${c.tcs.length}${mark[c.kind]}`}`).join("  ")}`);
    }
    const kind = (k: string) => cov.cells.filter((c) => c.kind === k);
    console.log(`적용 대상 ${kind("covered").length} · 누락 후보 ${kind("gap").length} · 적용 대상 아님 ${kind("not-applicable").length}`);
    if (cov.gaps.length) console.log(`누락 후보: ${kind("gap").map((c) => `${c.a}×${c.b}${c.deprecated.length ? `(폐기 TC만: ${c.deprecated.join(", ")})` : ""}`).join(", ")}`);
    for (const c of kind("not-applicable")) console.log(`적용 대상 아님 ${c.a}×${c.b}${c.notApplicable?.reason ? `: ${c.notApplicable.reason}` : ""}`);
    for (const c of kind("covered").filter((c) => c.notApplicable)) console.log(`주의 ${c.a}×${c.b}는 '적용 대상 아님'으로 지정됐지만 TC가 있음(${c.tcs.join(", ")}): 지정을 해제하거나 TC를 확인`);
    for (const n of cov.unusedDeclarations) console.log(`주의 '적용 대상 아님' ${n.axes.join("×")} ${n.cell.join("×")}: 그 값을 쓰는 TC가 없음`);
    if (cov.missingAxis.length) console.log(`축 값 없는 TC: ${cov.missingAxis.join(", ")}`);
    return 0;
  }

  if (cmd === "not-applicable") {
    const [a, b, va, vb] = rest;
    if (!a || !b || !va || !vb || rest.length !== 4) {
      console.log(USAGE);
      return 1;
    }
    for (const axis of [a, b]) if (!cfg.axes.includes(axis)) console.log(`주의 "${axis}"는 설정 axes(${cfg.axes.join(", ")})에 없음`);
    const decl = checkDeclaration({ axes: [a, b], cell: [va, vb], reason: (values.reason as string | undefined) ?? "" }, "인자");
    const list = await setNotApplicable(cfg.dataDir, decl, !values.remove);
    console.log(`${values.remove ? "해제" : "지정"}: ${a}=${va} × ${b}=${vb}${!values.remove && decl.reason ? ` (${decl.reason})` : ""}. 선언 ${list.length}개 (${join(cfg.dataDir, "coverage.json")})`);
    return 0;
  }

  if (cmd === "ced-check" || cmd === "refs") {
    if (!cfg.contextColumn) throw new Error("설정 contextColumn이 없어 맥락 참조를 읽을 수 없음");
    const cedDir = cfg.cedDir ?? "ced";
    const index = await loadCed(cedDir);
    for (const i of index.issues) console.log(`주의 CED: ${i}`);
    const tcs = (await loadRecords(cfg)).filter((r) => !sourceKey || selectSources(cfg, sourceKey).includes(r.src)).map((r) => ({ name: r.name, fields: r.fields }));

    if (cmd === "refs") {
      const [query] = rest;
      if (!query) {
        console.log(USAGE);
        return 1;
      }
      const r = lookupRefs(tcs, cfg.contextColumn, index, query);
      const asLabel = { column: "컬럼", table: "테이블", note: "CED 노트" };
      console.log(`"${query}" (${r.as.map((a) => asLabel[a]).join("·") || "알 수 없는 형식"})`);
      for (const n of r.notes) console.log(`  노트 ${n.file} [${n.status || "상태 없음"}] appearsIn: ${n.appearsIn.join(", ") || "없음"}`);
      const via = { db: "맥락 db", ced: "맥락 ced", "note-column": "노트의 컬럼을 db로", "column-note": "컬럼이 든 노트를 ced로" };
      console.log(`걸린 TC ${new Set(r.hits.map((h) => h.tc)).size}개`);
      for (const h of r.hits) console.log(`  ${h.tc}  ← ${via[h.via]} ${h.ref}`);
      return 0;
    }

    const findings = checkRefs(tcs, cfg.contextColumn, index);
    const label: Record<string, string> = {
      "missing-note": "깨진 참조",
      "bad-context": "맥락 오류",
      "column-case": "대소문자",
      "ambiguous-note": "모호",
      "inactive-note": "확인 안 된 노트",
      "column-not-in-ced": "CED에 없는 컬럼",
    };
    console.log(`TC ${tcs.length}개 · CED 노트 ${index.notes.length}개 (${cedDir})`);
    for (const f of findings) console.log(`${BROKEN.has(f.kind) ? "오류" : "주의"} [${label[f.kind]}] ${f.tc}${f.ref ? ` "${f.ref}"` : ""}: ${f.detail}`);
    const broken = findings.filter((f) => BROKEN.has(f.kind)).length;
    console.log(`오류 ${broken} · 주의 ${findings.length - broken}`);
    return broken > 0 ? 2 : 0;
  }

  if (cmd === "health") {
    const index = cfg.contextColumn ? await loadCed(cfg.cedDir ?? "ced") : undefined;
    for (const i of index?.issues ?? []) console.log(`주의 CED: ${i}`);
    let fragments: Fragments | undefined;
    try {
      fragments = new Map(Object.entries(parseJson(await readFile(join(cfg.dataDir, "fragments.json"), "utf8")) as Record<string, string>));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    const rules = cfg.rules ? await loadRules(cfg.rules) : undefined;
    const rows: Array<{ name: string; health: Health }> = [];
    for (const src of selectSources(cfg, sourceKey)) {
      const store = new JsonStore(src.dataDir);
      const history = new HistoryStore(src.dataDir);
      let sheet: { conflicts: Map<string, string[]>; held: Map<string, string> } | undefined;
      if (values.sheet) {
        const plan = await planSync(cfg, src, await providerFor(src.spreadsheetId), store);
        const conflicts = new Map<string, string[]>();
        for (const c of plan.merge.conflicts) conflicts.set(c.id, [...(conflicts.get(c.id) ?? []), conflictText(c)]);
        sheet = { conflicts, held: plan.held };
      }
      const { records, issues } = await store.readAll();
      issues.forEach((i) => console.log(`주의 JSON[${sourceLabel(src)}]: ${i}`));
      for (const [id, fields] of records) {
        const name = multi ? `${src.key}/${id}` : id;
        const last = (await history.read(id)).at(-1);
        rows.push({
          name,
          health: diagnose({
            name,
            fields,
            contextColumn: cfg.contextColumn,
            ced: index,
            fragments,
            lastRevisionAt: last && last.kind !== "deleted" ? last.at : undefined,
            rules,
            sheet: sheet && { conflicts: sheet.conflicts.get(id) ?? [], held: sheet.held.get(id) },
          }),
        });
      }
    }
    console.log(`TC ${rows.length}개 · ${summarize(rows.map((r) => r.health)).map(([s, n]) => `${s} ${n}`).join(" · ")}`);
    if (!values.sheet) console.log("(시트를 읽지 않아 CONFLICTED는 판정하지 않음: --sheet)");
    for (const r of rows) {
      if (r.health.state === "VALID" && !values.all) continue;
      console.log(`${r.health.state.padEnd(10)} ${r.name}`);
      for (const why of r.health.reasons) console.log(`  [${why.state}] ${why.detail}`);
    }
    return rows.some((r) => r.health.state === "BROKEN" || r.health.state === "CONFLICTED") ? 2 : 0;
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

  if (cmd === "serve") {
    if (rest.length > 0) throw new Error(`serve: 알 수 없는 인자 ${rest.join(" ")} (pnpm dev에는 -- 없이 --config·--port를 붙이세요)`);
    const port = Number(values.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`--port ${values.port as string}: 0~65535 정수`);
    const { createDashboard } = await import("./web/server.ts");
    const dash = createDashboard(cfg, providerFor, { configPath: values.config as string, dev: values.dev as boolean });
    const bound = await dash.listen(port);
    console.log(`대시보드: http://127.0.0.1:${bound}/  (이 PC에서만 열림, Ctrl+C로 종료)`);
    console.log("시트는 Preview 버튼을 누를 때만 읽습니다. 같은 폴더에서 CLI sync를 동시에 돌리지 마세요.");
    if (values.dev) console.log("dev 모드: 왼쪽 사이드바 아래 UI 검사(Ctrl+Alt+I)를 쓸 수 있습니다.");
    return new Promise<number>(() => {});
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
    const store = new JsonStore(src.dataDir);
    const history = new HistoryStore(src.dataDir);
    const exec = executionColumnsOf(cfg);
    let rp: RestorePlan;
    try {
      rp = await planRestore(store, history, tcId, chosen.rev, exec);
    } catch (e) {
      console.error((e as Error).message);
      return 1;
    }
    console.log(`${tcId}: JSON을 r${chosen.rev}의 정의로 되돌림${rp.current ? "" : " (JSON 없음: 새로 만듦)"}`);
    if (rp.changed.length === 0) {
      console.log("변경 없음: 지금 JSON의 정의가 이미 같음");
      return 0;
    }
    for (const k of rp.changed) console.log(`[${k}]
  전: ${JSON.stringify(rp.current?.[k] ?? "")}
  후: ${JSON.stringify(rp.next[k] ?? "")}`);
    if (!values.apply) return preview();
    const made = await applyRestore(store, history, tcId, rp, exec);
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

function printProposal(p: Proposal, stop: string[]): void {
  const state = p.status === "open" ? (stop.length ? "적용 불가" : "검토 대기") : p.status === "applied" ? `적용됨(${p.review?.by}, ${p.review?.at})` : `거절됨(${p.review?.by}, ${p.review?.at})`;
  const base = p.base.rev === null ? "" : ` r${p.base.rev}`;
  console.log(`${p.id}  ${KIND_LABEL[p.kind]}  ${p.tc}${base}  작성 ${p.author}  ${state}`);
  for (const r of p.rules) console.log(`  규칙 ${r.id} ${r.from === null ? "연결 없음" : `r${r.from}`} → r${r.to}`);
  for (const c of p.changes) console.log(`  [${c.field}] ${JSON.stringify(c.before)} → ${JSON.stringify(c.after)}  이유: ${c.reason}`);
  if (p.kept) console.log(`  유지한 의도: ${p.kept}`);
  if (p.changed) console.log(`  바뀐 의도: ${p.changed}`);
  if (p.undecidedReason) console.log(`  판단 보류: ${p.undecidedReason}`);
  for (const e of p.review?.edited ?? []) console.log(`  검토자가 고친 After: ${e.field} (제안: ${JSON.stringify(e.proposed)})`);
  for (const s of stop) if (p.status === "open") console.log(`  ✕ ${s}`);
}

async function requireRules(cfg: Config): Promise<RuleIndex> {
  if (!cfg.rules) throw new Error('설정 rules가 없음: {"rules": {"sheet": "규칙"}}를 추가하고 init --apply로 탭을 만드세요(README "규칙과 영향")');
  return loadRules(cfg.rules);
}

function requireContext(cfg: Config): string {
  if (!cfg.contextColumn) throw new Error("설정 contextColumn이 없어 맥락 requirements를 읽을 수 없음");
  return cfg.contextColumn;
}

/** --by, or Git user.name in the config file's folder. */
async function reviewer(by: string | undefined, configPath: string): Promise<string> {
  if (by !== undefined && by.trim() !== "") return by.trim();
  const name = await gitUserName(dirname(resolve(configPath)));
  if (!name) throw new Error("검토자 이름을 정하지 못함: Git user.name을 설정하거나 --by <이름>");
  return name;
}

function printImpacts(impacts: TcImpact[], all: boolean): void {
  const count = (s: string) => impacts.filter((i) => i.state === s).length;
  console.log(`TC ${impacts.length}개 · ${IMPACT_ORDER.map((s) => `${IMPACT_LABEL[s]} ${count(s)}`).join(" · ")}`);
  for (const state of IMPACT_ORDER) {
    if ((state === "ok" || state === "deprecated") && !all) continue;
    const list = impacts.filter((i) => i.state === state);
    if (list.length === 0) continue;
    console.log(`${IMPACT_LABEL[state]} ${list.length}`);
    for (const i of list) {
      const notes = [...i.errors, ...i.links.filter((l) => l.state !== "current" || all).map(linkText)];
      console.log(`  ${i.name}${notes.length ? `  ${notes.join("; ")}` : ""}`);
    }
  }
}

function printEvaluation(e: ReturnType<typeof evaluate>): void {
  const pct = (a: number, b: number) => (b === 0 ? "-" : `${Math.round((a / b) * 100)}%`);
  const predicted = e.found.length + e.falseAlarms.length;
  console.log(`정답 영향 TC ${e.truth}개 · 식별 ${predicted}개 · 맞힘 ${e.found.length} · 누락 ${e.missed.length} · 오탐 ${e.falseAlarms.length}`);
  console.log(`재현율 ${pct(e.found.length, e.truth)} · 정밀도 ${pct(e.found.length, predicted)}`);
  for (const m of e.missed) console.log(`  누락 ${m.tc}: ${m.why}`);
  for (const f of e.falseAlarms) console.log(`  오탐 ${f.tc}: ${f.why}`);
  if (e.pending.length) console.log(`분류 대기 TC ${e.pending.length}개(아직 판단 안 됨): ${e.pending.join(", ")}`);
  const c = e.candidateRecall;
  console.log(`연결이 없거나 틀린 정답 영향 TC ${c.needed}개 중 키워드 후보에 정답 규칙이 있는 TC ${c.suggested.length}개${c.notSuggested.length ? ` (없음: ${c.notSuggested.join(", ")})` : ""}`);
  for (const w of e.wrongLinks) console.log(`  정답표에 없는 연결 ${w.tc} → ${w.rule}`);
  for (const m of e.missingLinks) console.log(`  빠진 연결 ${m.tc} → ${m.rule}`);
  console.log("한계: 합성 표본과 정답표를 같은 작성자(Claude)가 만들었으므로 자기 채점이다. 실제 TC·규칙에서의 성능을 뜻하지 않는다.");
}

function printDraftScore(s: DraftScore): void {
  const n = (v: keyof typeof VERDICT_LABEL) => s.verdicts.filter((x) => x.verdict === v).length;
  const pct = (a: number, b: number) => (b === 0 ? "-" : `${Math.round((a / b) * 100)}%`);
  console.log(`정답 영향 TC ${s.truth}개 · 맞음 ${n("correct")} (${pct(n("correct"), s.truth)}) · 틀린 수정 ${n("wrong")} · 놓침 ${n("missed")} · 판단 보류 ${n("undecided")} · 초안 없음 ${n("absent")}${n("unchecked") ? ` · 기준 없음 ${n("unchecked")}` : ""}`);
  console.log(`불필요한 변경 ${s.unneeded.length} · 추가 제안 ${s.added.length} · 읽지 못한 초안 ${s.invalid.length}`);
  for (const v of s.verdicts) if (v.verdict !== "correct") console.log(`  ${VERDICT_LABEL[v.verdict]} ${v.tc}${v.why ? `: ${v.why}` : ""}`);
  for (const u of s.unneeded) console.log(`  불필요한 변경 ${u.tc}: ${u.kind === "deprecate" ? "폐기" : u.fields.join(", ")} (정답표상 바꿀 필요 없음)`);
  for (const a of s.added) console.log(`  추가 제안 ${a}: 정답표 밖, 사람이 확인`);
  for (const i of s.invalid) console.log(`  초안 #${i.index + 1}: ${i.why}`);
  console.log("한계: 문구 포함·제외 검사라 의미가 같아도 표현이 다르면 틀림, 표현이 같아도 의미가 다르면 맞음이 될 수 있다. 정답표 작성자와 초안 작성자가 같으면 자기 채점이다.");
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
