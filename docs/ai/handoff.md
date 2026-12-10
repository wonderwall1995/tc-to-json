# 인수인계

- 갱신 시각·작성 도구: 2026-12-11, Claude Code
- 목표: QA TestCase를 Google Sheets 행 ↔ 행 단위 JSON으로 다루며 TC를 작성·유지보수·복구·개선한다. 장기 목적은 테스트 자산의 지속적 유효성 유지(`docs/plan/2026-12-10-additional-planning.md`).
- 작업 폴더·브랜치·기준 커밋: `projects/tc-to-json`, `main`, REQ-0003은 `12409d7` 위 커밋 1개로 origin/main에 푸시(2026-12-11, 사용자 요청). 원격 origin(GitHub 공개).
- 진행 상태: REQ-0001·REQ-0002 완료. 활성(최근) 작업 [REQ-0003](tasks/REQ-0003/README.md) 검사 등록과 변경 이력·복원 — 완료·커밋·푸시(2026-12-11). 최신 세션: [2026-12-10_172021](tasks/REQ-0003/sessions/2026-12-10_172021_UTC_claude_39005df2.md).
- 결정 사항: `decisions.md` — TypeScript, Sheets 원본 + 양쪽 편집(필드 단위 3-way 병합), 서비스 계정(`keyFile`), 쓰기 평면·읽기 입체, 조각 1단계, 열 12개(ID·대/중/소분류·사전 조건·동작·기대 결과·테스트데이터·결과·비고·맥락·환경), 축=대·중·소분류·환경, 맥락=JSON 객체, CED는 `ced/`에 복사, 우선순위 1~6, 여러 시트 `sources`(2026-12-11). 2026-12-11 REQ-0003: History `<dataDir>/history/<ID>.jsonl`(Git 포함, Base와 분리), `executionColumns` 기본 결과, sync --apply 끝에 정의 변경만 Revision, restore는 JSON만, schemaVersion 1. 후속 순서: 웹 대시보드 → 대량 삭제 안전장치.
- 완료한 변경: CLI(init·set-header·rename-column·sync·coverage·show), README, examples, ced/README, docs/plan(기획 원문·backlog). 커밋 후: 여러 시트 `sources`(config·sync·init·cli, `--source`), `test/sources.test.ts`, `examples/config.sources.json`, README 절. REQ-0003: checks.json(test·typecheck), `src/history.ts`, history·restore 명령, schemaVersion, executionColumns, `test/history.test.ts`, README "변경 이력·복원".
- 미커밋 파일·사용자 기존 변경: 없음(REQ-0003 커밋·푸시). `docs/ai/verification.json`은 미추적으로 둠(커밋 여부 미정). Git 제외: `tc-to-json.config.json`, `node_modules/`, `*.key.json`, `.secrets/`, `data/.sync/`.
- 검증 명령·결과: (2026-12-11 REQ-0003) `pnpm test` 43개 통과, `pnpm typecheck` exit 0, 하네스 `verify .` exit 1 — unit tests·type check passed, security `known_gaps_only`(발견 없음, TS SAST 어댑터 없음, pnpm audit passed) → verify 전체는 통과 아님. 이전: REQ-0002 기록 참고.
- 실제 동작 확인: 실제 시트 연결·읽기·쓰기·양방향 sync(REQ-0002). REQ-0003 이력·복원은 파일 공급자 CLI로만 확인(r1 기준 → 시트 수정 r2 → restore r3 → sync가 시트 복원).
- 실제 시트 데이터 행(2026-12-11, 사용자 입력 3행): 시트→JSON 생성·갱신, JSON→시트 행 추가·셀 수정, 충돌 시 양쪽 보존, 헤더 삭제 시 중단 확인(세션 기록에 상세).
- 미검증 항목·제약: 실제 시트에서 history·restore, 실제 시트 sources(여러 탭·파일), 수식·서식 셀 영향, 429 재시도, TC 대량일 때 이력 읽기 비용. 훅 신뢰는 사용자 구성.
- 시도했지만 안 된 것: 없음. 실제 실행 중 찾은 결함(BOM, 한글 조각 ID, 읽기 실패 JSON 삭제 오인, keyFile 혼동, 조각 탭 부재)은 모두 수정.
- 남은 작업: 실제 시트 첫 sync --apply로 이력 기준 r1 생성 후 `data/history/` 커밋. 이후 새 REQ(사용자 지정 순서):
  1. 웹 대시보드·로컬 API(backlog 후보 설명 참고, 시작 전: 호출할 다른 웹의 정체).
  2. 대량 삭제 안전장치.
  3. 이후 backlog 4 CED 참조 검증·역조회 → 5 Health 진단 → 6 영향 분석·수정 제안.
- 다음 시작점: `projects/tc-to-json` 루트에서 `/req` → "기존 프로젝트에서 새 작업" → 웹 대시보드·로컬 API. `git status`·`git log`로 대조.
