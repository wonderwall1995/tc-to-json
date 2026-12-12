# 프로젝트 맥락

프로젝트 소유자가 채운다. 모르는 항목은 추측하지 않는다.

- 목적: QA TestCase의 개별 Row를 JSON으로 파싱하고, 이 JSON 상태로 TestCase를 작성·유지보수·복구·개선한다.
- 주요 경로와 구조: TypeScript(Node 22.18+ 직접 실행, 빌드 없음). `src/`(model·table·merge·store·sync·fragments·coverage·provider·sheets·config·cli), `test/`, `examples/`, `data/tcs/`(행 JSON), `data/.sync/base.json`(마지막 동기화 상태, 병합용·Git 제외), `data/history/<ID>.jsonl`(복원용 TC Revision, Git 포함), `ced/<제품>/`(복사해 둔 CED). 원본은 Google Sheets, 인증은 서비스 계정.
- 개발 실행 명령: `pnpm install`, `node src/cli.ts sync [--apply] --config <설정>`, `coverage <축A> <축B>`, `show <ID>`, `history <ID> [--rev N]`, `restore <ID> --rev N [--apply]`, `serve [--port 4317] [--dev]`(`pnpm dev` = `serve --dev`, 로컬 대시보드 `src/web/`, 탭 등록·해제·init 포함, dev 모드만 UI 검사기 `inspector.js`), `ced-check`, `refs <컬럼|테이블|노트>`, `health [--sheet] [--all]`(TC 품질 상태 진단 `src/health.ts`, 대시보드 Health 화면), `coverage <축A> <축B>`·`not-applicable <축A> <축B> <값A> <값B> [--reason] [--remove]`(칸 분류, `<dataDir>/coverage.json`, 대시보드 Coverage 화면)(대시보드 열 숨김은 Suite별 `<dataDir>/view.json`, 표시만)(Suite 스냅샷은 대시보드 '저장', `src/snapshot.ts`, `<dataDir>/snapshots/` Git 포함)(`src/ced.ts`, 설정 `cedDir` 기본 `ced`). 규칙(설정 `rules`, `src/rules.ts`, `<dataDir>/rules/`): `rules`·`classify`·`impact`·`link`·`review`·`link-candidates`·`rules-eval`, 대시보드 "규칙 영향" 화면. 합성 표본 `examples/lockout/`(`node examples/lockout/setup.ts <빈 폴더> --classify`). 대량 삭제는 `sync --apply --allow-deletes N`(설정 `deleteGuard`, 기본 5), 대량 비우기는 `--allow-clears N`(설정 `clearGuard`, 기본 5). 설정 예시는 `examples/`.
- 검사·테스트 명령: `pnpm test`(node --test), `pnpm typecheck`(tsc). `docs/ai/checks.json`에 test·typecheck·security 등록(2026-12-11, REQ-0003). 하네스 `verify`의 security는 JS/TS SAST 포함 통과(2026-12-12, REQ-0011에서 발견 3건을 코드로 해결).
- 프로젝트 고유 규칙: 쓰기 평면·읽기 입체, 조각 참조 1단계, 필드 단위 3-way 병합, 시트 행 자동 삭제 금지, 서비스 계정 키는 저장소 밖(`*.key.json`·`.secrets/`·`tc-to-json.config.json` Git 제외). 결정은 decisions.md.
- 공유 DB·포트 등 외부 자원: Google Sheets API(서비스 계정). 맥락 문서는 별도 저장소 dbviewer-tagger가 만드는 CED(읽기 전용 참조 후보).
