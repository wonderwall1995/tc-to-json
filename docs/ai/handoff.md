# 인수인계

- 갱신 시각·작성 도구: 2026-12-11, Claude Code
- 목표: QA TestCase를 Google Sheets 행 ↔ 행 단위 JSON으로 다루며 TC를 작성·유지보수·복구·개선한다. 장기 목적은 테스트 자산의 지속적 유효성 유지(`docs/plan/2026-12-10-additional-planning.md`).
- 작업 폴더·브랜치·기준 커밋: `projects/tc-to-json`, `main`. REQ-0003(`b3091ae`)·REQ-0004 커밋을 origin/main에 푸시(2026-12-11, 사용자 요청). 원격 origin(GitHub 공개).
- 진행 상태: REQ-0001~0003 완료. 활성(최근) 작업 [REQ-0004](tasks/REQ-0004/README.md) 로컬 웹 대시보드 1차 — 완료·커밋·푸시(2026-12-11). 최신 세션: [2026-12-10_174837](tasks/REQ-0004/sessions/2026-12-10_174837_UTC_claude_0a4600b6.md).
- 결정 사항: `decisions.md` — TypeScript, Sheets 원본 + 양쪽 편집(필드 단위 3-way 병합), 서비스 계정(`keyFile`), 쓰기 평면·읽기 입체, 조각 1단계, 열 12개(ID·대/중/소분류·사전 조건·동작·기대 결과·테스트데이터·결과·비고·맥락·환경), 축=대·중·소분류·환경, 맥락=JSON 객체, CED는 `ced/`에 복사, 우선순위 1~6, 여러 시트 `sources`(2026-12-11). 2026-12-11 REQ-0003: History `<dataDir>/history/<ID>.jsonl`(Git 포함, Base와 분리), `executionColumns` 기본 결과, sync --apply 끝에 정의 변경만 Revision, restore는 JSON만, schemaVersion 1. 후속 순서: 웹 대시보드 → 대량 삭제 안전장치. REQ-0004: Sheets=동료 배포, 로컬 대시보드=사용자 작업대(병합 엔진 유지, 동료 수정은 Preview의 들어온 변경), 1차 범위 편집→Preview→적용·이력, 외부 웹 API 보류.
- 완료한 변경: CLI(init·set-header·rename-column·sync·coverage·show), README, examples, ced/README, docs/plan(기획 원문·backlog). 커밋 후: 여러 시트 `sources`(config·sync·init·cli, `--source`), `test/sources.test.ts`, `examples/config.sources.json`, README 절. REQ-0003: checks.json(test·typecheck), `src/history.ts`, history·restore 명령, schemaVersion, executionColumns, `test/history.test.ts`, README "변경 이력·복원". REQ-0004: `serve`/`pnpm dev` 대시보드(`src/web/`), `src/preview.ts`, `src/providers.ts`, Preview 지문 검사(LocalChangedError, CLI 포함), `test/dashboard.test.ts`, README "로컬 대시보드".
- 미커밋 파일·사용자 기존 변경: 없음(REQ-0004 커밋·푸시). `docs/ai/verification.json`은 미추적으로 둠(커밋 여부 미정). Git 제외: `tc-to-json.config.json`, `node_modules/`, `*.key.json`, `.secrets/`, `data/.sync/`.
- 검증 명령·결과: (2026-12-11 REQ-0004) `pnpm test` 46개 통과, `pnpm typecheck` exit 0, 하네스 `verify .` exit 1 — unit tests·type check passed, security `known_gaps_only`(발견 없음, TS/JS SAST 어댑터 없음) → 통과 아님. 이전 REQ는 각 세션 기록.
- 실제 동작 확인: 실제 시트 연결·읽기·쓰기·양방향 sync(REQ-0002). 이력·restore(REQ-0003)와 대시보드(REQ-0004)는 파일 공급자 + headless 브라우저로만 확인(편집→Preview 칸 강조→적용→이력→restore, 페이지 오류 0).
- 실제 시트 데이터 행(2026-12-11, 사용자 입력 3행): 시트→JSON 생성·갱신, JSON→시트 행 추가·셀 수정, 충돌 시 양쪽 보존, 헤더 삭제 시 중단 확인(세션 기록에 상세).
- 미검증 항목·제약: 실제 시트에서 대시보드·history·restore, 여러 source 전환 화면, 실제 시트 sources, 수식·서식 셀, 429 재시도, 대량 TC 성능. 훅 신뢰는 사용자 구성.
- 시도했지만 안 된 것: 없음. 실제 실행 중 찾은 결함(BOM, 한글 조각 ID, 읽기 실패 JSON 삭제 오인, keyFile 혼동, 조각 탭 부재)은 모두 수정.
- 남은 작업: 실제 시트로 `pnpm dev` 사용(첫 적용 때 이력 r1, 이후 `data/history/` 커밋). 이후 새 REQ(사용자 지정 순서):
  1. 대시보드 2차(시트·탭 관리: source 추가·init 버튼) 여부 결정.
  2. 대량 삭제 안전장치.
  3. 이후 backlog 4 CED 참조 검증·역조회 → 5 Health 진단 → 6 영향 분석·수정 제안.
- 다음 시작점: `projects/tc-to-json` 루트에서 `/req` → 커밋 여부 확인 → 대시보드 2차 여부 또는 대량 삭제 안전장치. `git status`·`git log`로 대조.
