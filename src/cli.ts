import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadConfig, type Config } from "./config.ts";
import { coverage } from "./coverage.ts";
import { expand, type Fragments } from "./fragments.ts";
import { parseContext } from "./context.ts";
import { applyInit, planInit, planRename, planSetHeader } from "./init.ts";
import { FileProvider, type TableProvider } from "./provider.ts";
import { JsonStore, parseJson } from "./store.ts";
import { applySync, planSync, SheetChangedError, SyncBlockedError, type Plan } from "./sync.ts";

const USAGE = `사용법: node src/cli.ts <명령> [--config tc-to-json.config.json]

  init [--apply]           탭·헤더 준비(없는 탭 생성, 빈 헤더 채움, 빠진 열은 끝에 추가). 기존 열·데이터는 안 건드림
  set-header [--apply]     헤더 행 전체를 설정 columns 순서로 교체(데이터 행이 없을 때만)
  rename-column <옛> <새> [--apply]  시트 헤더 이름 하나 변경(데이터 유지, 다음 sync에서 JSON 키도 따라감)
  sync [--apply]           시트와 JSON을 3-way 병합. 기본은 미리 보기, --apply로 반영
  coverage <축A> <축B>     로컬 JSON을 두 축으로 교차해 빈 칸(누락 후보)을 보여 줌
  show <ID>                TC 하나를 조각(@참조)을 펼쳐 보여 줌`;

async function makeProvider(cfg: Config): Promise<TableProvider> {
  if (cfg.provider.type === "file") return new FileProvider(cfg.provider.path);
  const keyFile = cfg.provider.keyFile ?? process.env[cfg.provider.credentialsEnv];
  if (!keyFile) {
    throw new Error(`서비스 계정 키 파일 경로를 설정 provider.keyFile 또는 환경 변수 ${cfg.provider.credentialsEnv}에 지정하세요`);
  }
  const { SheetsProvider } = await import("./sheets.ts");
  return new SheetsProvider(cfg.provider.spreadsheetId, keyFile);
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

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { config: { type: "string", default: "tc-to-json.config.json" }, apply: { type: "boolean", default: false } },
  });
  const [cmd, ...rest] = positionals;
  if (!cmd) {
    console.log(USAGE);
    return 1;
  }
  const cfg = await loadConfig(values.config as string);
  const store = new JsonStore(cfg.dataDir);

  if (cmd === "init") {
    const provider = await makeProvider(cfg);
    const plans = await planInit(cfg, provider);
    for (const p of plans) {
      if (p.refused) console.log(`[${p.sheet}] 건드리지 않음: ${p.refused}`);
      else if (p.create) console.log(`[${p.sheet}] 탭 생성 + 헤더: ${p.added.join(" | ")}`);
      else if (p.added.length === 0) console.log(`[${p.sheet}] 변경 없음 (기존 열: ${p.existing.join(" | ")})`);
      else if (p.existing.length === 0) console.log(`[${p.sheet}] 빈 헤더 채움: ${p.added.join(" | ")}`);
      else console.log(`[${p.sheet}] 끝에 열 추가: ${p.added.join(" | ")}  (기존 열 유지: ${p.existing.join(" | ")})`);
    }
    if (!values.apply) {
      console.log("미리 보기만 했습니다. 반영하려면 --apply");
      return 0;
    }
    await applyInit(provider, plans);
    console.log("반영 완료");
    return plans.some((p) => p.refused) ? 2 : 0;
  }

  if (cmd === "set-header") {
    const provider = await makeProvider(cfg);
    const { before, cells } = await planSetHeader(cfg, provider);
    console.log(`[${cfg.sheet}] 헤더 교체\n  전: ${before.join(" | ")}\n  후: ${cfg.columns.join(" | ")}`);
    if (!values.apply) {
      console.log("미리 보기만 했습니다. 반영하려면 --apply");
      return 0;
    }
    await provider.write(cfg.sheet, cells, []);
    console.log("반영 완료");
    return 0;
  }

  if (cmd === "rename-column") {
    const [from, to] = rest;
    if (!from || !to) {
      console.log(USAGE);
      return 1;
    }
    const provider = await makeProvider(cfg);
    const cell = await planRename(cfg, provider, from, to);
    console.log(`[${cfg.sheet}] 열 이름 변경: "${from}" → "${to}" (데이터는 그대로)`);
    console.log("설정 파일의 columns·axes·contextColumn에 옛 이름이 있으면 함께 바꾸세요.");
    if (!values.apply) {
      console.log("미리 보기만 했습니다. 반영하려면 --apply");
      return 0;
    }
    await provider.write(cfg.sheet, [cell], []);
    console.log("반영 완료");
    return 0;
  }

  if (cmd === "sync") {
    const provider = await makeProvider(cfg);
    const plan = await planSync(cfg, provider, store);
    printPlan(plan);
    if (!values.apply) {
      console.log("미리 보기만 했습니다. 반영하려면 --apply");
      return 0;
    }
    try {
      await applySync(cfg, provider, store, plan);
    } catch (e) {
      if (e instanceof SyncBlockedError) {
        console.error("반영 중단, 아무것도 쓰지 않음: 차단 항목을 먼저 해결하세요.");
        return 3;
      }
      if (e instanceof SheetChangedError) {
        console.error(`반영 중단, 아무것도 쓰지 않음: ${e.message}. 다시 실행하세요.`);
        return 3;
      }
      throw e;
    }
    console.log("반영 완료");
    return plan.merge.conflicts.length > 0 || plan.held.size > 0 ? 2 : 0;
  }

  if (cmd === "coverage") {
    const [a, b] = rest;
    if (!a || !b) {
      console.log(USAGE);
      return 1;
    }
    const { records, issues } = await store.readAll();
    issues.forEach((i) => console.log(`주의 JSON: ${i}`));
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
    const { records } = await store.readAll();
    const fields = id ? records.get(id) : undefined;
    if (!fields) {
      console.error(`TC "${id ?? ""}" 없음`);
      return 1;
    }
    let fragments: Fragments = new Map();
    try {
      fragments = new Map(Object.entries(parseJson(await readFile(join(cfg.dataDir, "fragments.json"), "utf8")) as Record<string, string>));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    for (const [k, v] of Object.entries(fields)) {
      if (k === cfg.contextColumn) {
        const ctx = parseContext(v);
        console.log(`[${k}]\n${ctx.value ? JSON.stringify(ctx.value, null, 2) : v}${ctx.errors.length ? `\n  (맥락 오류: ${ctx.errors.join("; ")})` : ""}`);
        continue;
      }
      const { text, unknown } = expand(v, fragments);
      console.log(`[${k}]\n${text}${unknown.length ? `\n  (모르는 조각: ${unknown.map((u) => "@" + u).join(", ")})` : ""}`);
    }
    return 0;
  }

  console.log(USAGE);
  return 1;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error((e as Error).message);
    process.exit(1);
  },
);
