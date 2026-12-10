# 인수인계

- 갱신 시각·작성 도구: 2026-12-10, Claude Code
- 목표: QA TestCase를 Google Sheets 행 ↔ 행 단위 JSON으로 다루며 TC를 작성·유지보수·복구·개선한다. 장기 목적은 테스트 자산의 지속적 유효성 유지(`docs/plan/2026-12-10-additional-planning.md`).
- 작업 폴더·브랜치·기준 커밋: `projects/tc-to-json`, `master`, 첫 커밋(이 문서를 포함한 초기 커밋). 원격 없음.
- 진행 상태: REQ-0001 완료. [REQ-0002](tasks/REQ-0002/README.md)는 인수인계 대기 — 구현·자동 검사·실제 시트 연결과 헤더 쓰기까지 완료, 실제 데이터 행 동기화만 남음. 최신 세션: [2026-12-10_031841](tasks/REQ-0002/sessions/2026-12-10_031841_UTC_claude_cdb2d18f.md).
- 결정 사항: `decisions.md` — TypeScript, Sheets 원본 + 양쪽 편집(필드 단위 3-way 병합), 서비스 계정(`keyFile`), 쓰기 평면·읽기 입체, 조각 1단계, 열 12개(ID·대/중/소분류·사전 조건·동작·기대 결과·테스트데이터·결과·비고·맥락·환경), 축=대·중·소분류·환경, 맥락=JSON 객체, CED는 `ced/`에 복사, 우선순위 1~6.
- 완료한 변경: CLI(init·set-header·rename-column·sync·coverage·show), README, examples, ced/README, docs/plan(기획 원문·backlog).
- 미커밋 파일·사용자 기존 변경: 없음(첫 커밋 후). Git 제외: `tc-to-json.config.json`(시트 ID·키 경로), `node_modules/`, `*.key.json`, `.secrets/`. 서비스 계정 키는 저장소 밖.
- 검증 명령·결과: `pnpm test` 31개 통과, `pnpm typecheck` 0. 하네스 `security`: 비밀값(작업 트리) passed, Git 이력 not_applicable(커밋 전 실행), python-sast passed, 의존성(package.json·pnpm-lock) not_run(어댑터 없음), TypeScript SAST not_run(어댑터 없음) → 보안 검사 전체는 통과가 아님. `checks.json` 미등록.
- 실제 동작 확인: 실제 시트 연결·읽기, init/set-header/rename-column 쓰기. 파일 공급자로 CLI 양방향 동기화·충돌·coverage.
- 미검증 항목·제약: 실제 시트 데이터 행 sync(시트→JSON, JSON→시트 셀 쓰기, 충돌), 수식·서식 셀 영향, 429 재시도. 훅 신뢰는 사용자 구성(세션 실행 증거 미확인).
- 시도했지만 안 된 것: 없음. 실제 실행 중 찾은 결함(BOM, 한글 조각 ID, 읽기 실패 JSON 삭제 오인, keyFile 혼동, 조각 탭 부재)은 모두 수정.
- 남은 작업: REQ-0002 실제 데이터 행 동기화 검증, 이후 backlog 순서의 새 REQ들. 상세(순서대로):
  1. REQ-0002 마무리: 실제 시트 데이터 행 동기화 검증. 방법 B 추천 — 예시 TC 3개를 JSON으로 만들어 `sync --apply`로 시트에 추가 → 사용자가 시트에서 한 칸 수정 → `sync --apply`로 JSON 반영 → 같은 칸을 양쪽에서 바꿔 충돌 확인. 예시 행은 확인 후 사용자가 삭제. 방법 A(사용자가 직접 입력)도 가능 — 선택은 사용자에게 묻기.
  2. 이후 `docs/plan/backlog.md` 순서로 각각 새 REQ: 검사 등록(`pnpm test`·`pnpm typecheck`를 checks.json에) → 변경 이력·복원 → CED 참조 검증·역조회 → Health 진단 → 영향 분석·수정 제안.
- 다음 시작점: `projects/tc-to-json` 루트에서 새 세션 → `/req` → "진행 중인 작업 이어가기" → REQ-0002. `git status`·`git log` 확인, `node src/cli.ts init`(읽기 전용)으로 시트 상태 확인 후 위 1번.
