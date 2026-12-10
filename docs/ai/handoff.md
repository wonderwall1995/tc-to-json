# 인수인계

- 갱신 시각·작성 도구: 2026-12-11, Claude Code
- 목표: QA TestCase를 Google Sheets 행 ↔ 행 단위 JSON으로 다루며 TC를 작성·유지보수·복구·개선한다. 장기 목적은 테스트 자산의 지속적 유효성 유지(`docs/plan/2026-12-10-additional-planning.md`).
- 작업 폴더·브랜치·기준 커밋: `projects/tc-to-json`, `main`(2026-12-11 `master`에서 이름 변경, GitHub 기본 브랜치 main), 기준 `6ac9175`(첫 커밋). 원격 origin(GitHub 공개, 2026-12-11).
- 진행 상태: REQ-0001 완료. [REQ-0002](tasks/REQ-0002/README.md) 완료 — 구현·자동 검사·실제 시트 연결과 헤더 쓰기까지 완료, 여러 시트(sources) 추가 구현, 실제 시트 데이터 행 양방향 sync·충돌까지 확인 — 완료(2026-12-11). 최신 세션: [2026-12-10_145626](tasks/REQ-0002/sessions/2026-12-10_145626_UTC_claude_3bf36843.md).
- 결정 사항: `decisions.md` — TypeScript, Sheets 원본 + 양쪽 편집(필드 단위 3-way 병합), 서비스 계정(`keyFile`), 쓰기 평면·읽기 입체, 조각 1단계, 열 12개(ID·대/중/소분류·사전 조건·동작·기대 결과·테스트데이터·결과·비고·맥락·환경), 축=대·중·소분류·환경, 맥락=JSON 객체, CED는 `ced/`에 복사, 우선순위 1~6, 여러 시트 `sources`(2026-12-11).
- 완료한 변경: CLI(init·set-header·rename-column·sync·coverage·show), README, examples, ced/README, docs/plan(기획 원문·backlog). 커밋 후: 여러 시트 `sources`(config·sync·init·cli, `--source`), `test/sources.test.ts`, `examples/config.sources.json`, README 절.
- 미커밋 파일·사용자 기존 변경: 없음(2026-12-11 사용자 요청으로 여러 시트·검증 기록·TC JSON 3개 커밋, GitHub 공개 저장소 origin에 푸시). Git 제외에 `data/.sync/`(기기별 동기화 상태) 추가. Git 제외: `tc-to-json.config.json`(시트 ID·키 경로), `node_modules/`, `*.key.json`, `.secrets/`. 서비스 계정 키는 저장소 밖.
- 검증 명령·결과: (2026-12-11) `pnpm test` 36개 통과, `npx tsc --noEmit` exit 0, 파일 공급자로 탭 2개 CLI(init·sync·show·coverage·--source 거부) 확인, 실제 시트 기존 설정 sync 미리 보기 exit 0. (2026-12-10) 하네스 `security`: 비밀값(작업 트리) passed, Git 이력 not_applicable(커밋 전 실행), python-sast passed, 의존성(package.json·pnpm-lock) not_run(어댑터 없음, 대신 2026-12-11 `pnpm audit` 직접 실행: 알려진 취약점 없음), TypeScript SAST not_run(어댑터 없음) → 보안 검사 전체는 통과가 아님. `checks.json` 미등록.
- 실제 동작 확인: 실제 시트 연결·읽기, init/set-header/rename-column 쓰기. 파일 공급자로 CLI 양방향 동기화·충돌·coverage.
- 실제 시트 데이터 행(2026-12-11, 사용자 입력 3행): 시트→JSON 생성·갱신, JSON→시트 행 추가·셀 수정, 충돌 시 양쪽 보존, 헤더 삭제 시 중단 확인(세션 기록에 상세).
- 미검증 항목·제약: 실제 시트에서 sources(여러 탭·여러 파일), 수식·서식 셀 영향, 429 재시도. 훅 신뢰는 사용자 구성(세션 실행 증거 미확인).
- 시도했지만 안 된 것: 없음. 실제 실행 중 찾은 결함(BOM, 한글 조각 ID, 읽기 실패 JSON 삭제 오인, keyFile 혼동, 조각 탭 부재)은 모두 수정.
- 남은 작업: REQ-0002 실제 데이터 행 동기화 검증, 이후 backlog 순서의 새 REQ들. 상세(순서대로):
  1. (완료) REQ-0002. 여러 시트를 쓰려면 사용자 설정을 `sources`로 바꾸고 `init`(README "여러 시트").
  2. 웹 대시보드·로컬 API는 backlog 후보에 기록(사용자 선택: REQ-0002 먼저, 포트 5173 회피).
  3. 이후 `docs/plan/backlog.md` 순서로 각각 새 REQ: 검사 등록(`pnpm test`·`pnpm typecheck`를 checks.json에) → 변경 이력·복원 → CED 참조 검증·역조회 → Health 진단 → 영향 분석·수정 제안.
- 다음 시작점: `projects/tc-to-json` 루트에서 새 세션 → `/req` → "진행 중인 작업 이어가기" → REQ-0002. `git status`·`git log` 확인, `node src/cli.ts init`(읽기 전용)으로 시트 상태 확인 후 위 1번.
