/**
 * Build a working folder for the synthetic "login lockout" sample:
 *   1. copy config.json and sheet.v1.json (as sheet.json, a file provider standing in for Sheets)
 *   2. sync the TC tab and the rule tab (rules get r1)
 *   3. replace the rule tab with rules.v2.json and sync again (changed rules get r2)
 *   4. with --classify, record the rule-change calls from answers.json
 *
 *   node examples/lockout/setup.ts <폴더> [--classify]
 * then e.g. node src/cli.ts impact --config <폴더>/config.json
 */
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, rulesTarget, type Config, type Source } from "../../src/config.ts";
import { FileProvider } from "../../src/provider.ts";
import { classify, loadRules, parseChangeKind } from "../../src/rules.ts";
import { JsonStore, parseJson } from "../../src/store.ts";
import { applySync, planSync } from "../../src/sync.ts";

const HERE = import.meta.dirname;

async function syncOne(cfg: Config, src: Source, provider: FileProvider): Promise<void> {
  const store = new JsonStore(src.dataDir);
  await applySync(cfg, src, provider, store, await planSync(cfg, src, provider, store));
}

export async function buildLockout(dir: string, opts: { classify?: boolean } = {}): Promise<Config> {
  await mkdir(dir, { recursive: true });
  if ((await readdir(dir)).length > 0) throw new Error(`${dir}: 빈 폴더여야 함(기존 파일을 덮어쓰지 않음)`);
  await copyFile(join(HERE, "config.json"), join(dir, "config.json"));
  await copyFile(join(HERE, "sheet.v1.json"), join(dir, "sheet.json"));
  const cfg = await loadConfig(join(dir, "config.json"));
  if (cfg.provider.type !== "file") throw new Error("표본 설정은 file provider");
  const provider = new FileProvider(cfg.provider.path);
  const rt = rulesTarget(cfg)!;

  await syncOne(cfg, cfg.sources[0]!, provider);
  await syncOne(rt.cfg, rt.src, provider);

  const sheet = parseJson(await readFile(cfg.provider.path, "utf8")) as { sheets: Record<string, string[][]> };
  const v2 = parseJson(await readFile(join(HERE, "rules.v2.json"), "utf8")) as Record<string, string[][]>;
  sheet.sheets[rt.src.sheet] = v2[rt.src.sheet]!;
  await writeFile(cfg.provider.path, JSON.stringify(sheet, null, 2) + "\n", "utf8");
  await syncOne(rt.cfg, rt.src, provider);

  if (opts.classify) {
    const answers = parseJson(await readFile(join(HERE, "answers.json"), "utf8")) as { ruleChanges: Array<{ rule: string; rev: number; kind: string }> };
    for (const c of answers.ruleChanges) await classify(cfg.rules!, await loadRules(cfg.rules!), c.rule, c.rev, parseChangeKind(c.kind)!, "sample", "2026-12-02");
  }
  return cfg;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, flag] = process.argv.slice(2);
  if (!dir) {
    console.error("사용법: node examples/lockout/setup.ts <빈 폴더> [--classify]");
    process.exit(1);
  }
  buildLockout(resolve(dir), { classify: flag === "--classify" }).then(
    () => console.log(`준비됨: ${resolve(dir)}  (node src/cli.ts rules --config ${join(dir, "config.json")})`),
    (e: unknown) => {
      console.error((e as Error).message);
      process.exit(1);
    },
  );
}
