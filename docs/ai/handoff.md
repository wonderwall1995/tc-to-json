# 인수인계

## 2026-12-18 Codex — REQ-0017 DB 정의 자동 보완 기획

- 목표: PostgreSQL 컬럼 정의를 TC 테스트데이터 필드명과 연결하는 기획. [REQ-0017](tasks/REQ-0017/README.md), [세션](tasks/REQ-0017/sessions/2026-12-18_092202_UTC_codex_21e285b3.md), [초안](tasks/REQ-0017/design.md).
- 진행 상태: 사용자 요청으로 기획 보관 완료·구현 보류. DB 접속 구현이 과하다는 판단에 따라 문서만 커밋한다.
- 기준 브랜치·커밋: main `b4b31ad2dd94aaab2d46a1d21a3b1a26ca4d7a14`.
- 결정 사항: DEC-0001·DEC-0002. PostgreSQL 대상, 기재한 필드만 보완. 기획만 보관하며 구현은 보류한다.
- 완료한 변경: 기획 초안·REQ/세션·결정 기록. 제품 코드·실제 TC·DB 변경 없음.
- 미커밋 파일·사용자 기존 변경: 이번 문서 변경 외 기존 REQ-0015/0016 코드·문서·REQ-0014 세션·data/snapshots·verification 등 보존. 커밋·푸시 없음. 아래 REQ-0016 커밋/푸시는 예정 기록이며 현재 변경이 작업 트리에 남아 있음.
- 검증 명령·결과: req-help/list/new·--plain 성공, CodeGraph 현 소스·PostgreSQL 공식 문서 확인. diff --check 진단 없음. handoff-check는 세션 후속 결과 참조.
- 미검증 항목·제약: 문서 기획으로 verify·보안/제품 검사 미실행. DB 접속·보완·시트 반영 미구현/미검증. 실제 서버 버전 미확인.
- 시도했지만 안 된 것: 기본 인코딩 한글 깨짐·Python stdin 한글 치환 실패는 UTF-8 읽기·apply_patch로 전환. Git 전역 ignore 접근 경고에도 상태/HEAD 조회 성공.
- 남은 작업: 기획 보관 완료. 문서 5개만 `95fc1b074fadea11914dc950d04a949f72a8e8f0`으로 분리 커밋(REQ-0017, Codex), 저장 메시지·파일 목록 확인. 이 결과 기록은 후속 문서 커밋에 포함한다. 푸시 없음.
- 다음 시작점: 향후 명시적인 재개 요청이 있을 때 초안의 미정 항목을 논의한다.

## 2026-12-13 Claude — REQ-0013 커밋·푸시, REQ-0014 수정안 검토·적용 완료

- 활성 작업·세션: [REQ-0014](tasks/REQ-0014/README.md) 완료, 세션 [2026-12-12_213638_UTC_claude_de40a73b](tasks/REQ-0014/sessions/2026-12-12_213638_UTC_claude_de40a73b.md). 다음 후보는 REQ-0015(LLM 호출 여부 논의, 아직 기록 없음).
- 기준: `main`, HEAD `870e79d`(REQ-0013 커밋, 사용자 요청으로 origin/main 푸시 완료 `5aed946..870e79d`, Claude trailer 확인). 그 뒤 변경은 모두 미커밋.
- 변경(미커밋): 새 `src/proposals.ts`·`test/proposals.test.ts`·`examples/lockout/proposals.draft.json`·REQ-0014 세션·unverified, 수정 `src/cli.ts`(propose·proposals·approve·reject)·`src/web/server.ts`·`src/web/static/*`('수정안' 화면)·README·decisions·context, REQ-0013 세션 기록(커밋·푸시 결과).
- 결정: decisions 2026-12-13 '수정안 형식·저장', '수정안 검토·적용'(초안 + propose가 기준 고정, 승인 = 통째 적용·로컬 JSON만, TC 내용·Revision·규칙 버전이 바뀌면 거부).
- 검증: `pnpm test` 92개 통과·skip 0, `pnpm typecheck` exit 0, 하네스 `verify projects/tc-to-json` exit 0(test·typecheck·security passed).
- 실제 동작: 합성 표본으로 CLI(propose→승인→손으로 TC 수정 후 승인 거부·JSON 그대로→거절)와 headless Edge '수정안' 화면(After 수정 승인·거절·판단 보류 비활성, 오류 0) 확인. 시험으로 13개 승인 후 다시 볼 TC가 판단 보류 LG-13만 남고 sync가 시트에 반영됨을 확인.
- 미검증: [REQ-0014 목록](tasks/REQ-0014/unverified.md), [REQ-0013 목록](tasks/REQ-0013/unverified.md). 실제 Google Sheets, 다수 Suite·대량, After 품질 채점 없음.
- 다음 시작점: 사용자 요청 시 `(REQ-0014)` 커밋(REQ-0013 세션 기록 갱신 포함)·푸시. Codex 검토 제안. `data/snapshots/` 커밋 여부 미정.
## 2026-12-13 Claude — REQ-0013 규칙 근거·TC 연결·영향 식별 완료

- 활성 작업·세션: [REQ-0013](tasks/REQ-0013/README.md) 완료, 세션 [2026-12-12_210905_UTC_claude_0660050c](tasks/REQ-0013/sessions/2026-12-12_210905_UTC_claude_0660050c.md). 다음은 [REQ-0014](tasks/REQ-0014/README.md)(수정안·검토·적용, 정의만 됨).
- 기준: `main`, HEAD `5aed946`(origin보다 문서 커밋이 앞설 수 있음, 이번에 커밋·푸시 안 함). 시작 시 미추적 `data/snapshots/`·`docs/ai/verification.json`만 있었고 보존.
- 변경(미커밋): 새 `src/rules.ts`·`test/rules.test.ts`·`examples/lockout/`, 수정 `src/config.ts`(설정 `rules`)·`context.ts`(`requirements`)·`health.ts`·`cli.ts`(rules·classify·impact·link·review·link-candidates·rules-eval, sync·init 규칙 탭)·`web/server.ts`·`web/static/*`('규칙 영향' 화면)·`test/context.test.ts`(선행 결함 수정)·README·decisions·context.
- 결정: decisions 2026-12-13 6건(규칙 버전 = 규칙 행 Revision, 내용 열 해시 + 사람 분류, 삭제 = 의미 변경, `requirements: [{id, rev, by, at}]`, 연결 = 현재 버전 검토, Health 규칙 기준 STALE, 키워드 후보, 표본·기준선, 대시보드 API).
- 검증: `pnpm test` 87개 통과·skip 0, `pnpm typecheck` exit 0, 하네스 `verify projects/tc-to-json` exit 0(test·typecheck·security 모두 passed, JS/TS SAST 발견 0).
- 실제 동작: 합성 표본으로 CLI 전 흐름(분류→영향→후보→기준선→review·link→sync·init)과 headless Edge 대시보드(분류·변경 없음 확인·후보 연결·규칙 탭 Preview·Health, 페이지 오류 0) 확인. 기준선 재현율 50%·정밀도 63%(자기 채점).
- 미검증([누적 목록](tasks/REQ-0013/unverified.md)): 실제 Google Sheets 규칙 탭, 실제 데이터에서의 후보 품질, 대량 성능, 대시보드의 규칙 탭 대량 확인(CLI 안내), 여러 Suite 전환, 마지막 문구 수정 뒤 화면 재촬영.
- 실패·주의: CRLF 파일에 PowerShell 여러 줄 치환이 일부만 적용된 일이 있어 Edit 도구로 다시 적용. `C:\data` 잔여 파일은 이미 없어 삭제 불필요.
- 다음 시작점: 사용자 커밋 요청 시 `(REQ-0013)`·Claude trailer로 커밋. `data/snapshots/` 커밋 여부 미정. Codex 검토 제안(자동 호출 안 함). 그 뒤 `/req` 이어가기 → REQ-0014.
## 2026-12-13 Codex 제품 방향 분석 — REQ 사용 안 함

- 목표·상태: 사용자 요청에 따라 현재 구현과 LLM을 통한 TC 회복·결정/상태 모델·TMS·통합 프레임워크 구상을 분석했다. [분석 문서](../plan/2026-12-13-product-direction-analysis.md)에 코드 근거·간격·역할·첫 검증 시나리오를 기록했다. 논의용 제안이며 새 기획 합의나 구현 착수가 아니다.
- 기준: `main`, HEAD `0936405`. 아래 Claude 기록의 기존 미커밋 UI·문서·시험 변경과 미추적 스냅샷 등을 보존했다. 이번 변경은 분석 문서 신규 및 이 섹션 추가뿐이며 제품 코드 변경·커밋·푸시 없음.
- 분석 결론: 기존 동기화·이력·Preview는 회복 적용 기반이다. 현재 Coverage는 축 교차별 TC 존재, Health VALID는 진단 조건 충족이며, 의미적 정확성·모델 실행 커버리지의 증거는 아니다. LLM 수정 제안, 업무 규칙/전이 모델, 근거 버전별 검토, TC Revision·제품 버전과 연결된 실행 증거가 남은 간격이다. 목적·책임 분리는 문서의 제안이고 decisions에는 추가하지 않았다.
- 검증: `pnpm.cmd test` 79개 중 77개 통과·2개 실패·skip 0. `test/context.test.ts` 두 시험이 `parseConfig(raw, "/")` 이후 최상위 dataDir만 임시 폴더로 바꾸고 source의 dataDir은 남겨 `C:\data\history\T1.jsonl` EPERM 발생. 권한 상승·시험 수정·해당 경로 변경 없이 기록만 했다. `pnpm.cmd typecheck` exit 0. `pnpm` 최초 실행은 PowerShell 실행 정책으로 거부되어 `.cmd`로 전환했다.
- 실제 동작·미검증: 실제 Sheets·대상 제품·LLM 회복·모델 계측·프로젝트 간 연동은 실행하지 않았다. 인접 도구 역할은 README 및 api-factory context를 읽은 분석이며 구현 전체를 검증하지 않았다. 브리지 출력은 읽었으나 실제 SessionStart 활성 증거는 아니다. 기존 verification.json을 이번 테스트 결과로 덮어쓰지 않았다.
- 남은 작업·다음 시작점: 사용자와 목적 및 기능 하나의 회복 시나리오를 논의한다. 그 뒤 필요한 모델·근거·실행 기록의 최소 범위를 정한다. 시험의 source 경로 격리 문제는 별도 수정 후보. 아래 기존 REQ-0012 상태와 미검증 항목도 유지한다. handoff-check의 기존 자동 검증 지문과 이번 문서 변경 차이는 별도로 보고한다.

## 이전 구현 인수인계 — Claude Code

- 갱신 시각·작성 도구: 2026-12-13, Claude Code
- 목표: QA TestCase를 Google Sheets 행 ↔ 행 단위 JSON으로 다루며 TC를 작성·유지보수·복구·개선한다. 장기 목적은 테스트 자산의 지속적 유효성 유지(`docs/plan/2026-12-10-additional-planning.md`).
- 작업 폴더·브랜치·기준 커밋: `projects/tc-to-json`, `main`, 기준 HEAD `0936405`(REQ-0011까지 커밋·origin 푸시, 원격 GitHub 공개). REQ-0012 코드는 `e6eb530`, 이어서 기획·결정·REQ-0013/0014 정의 문서를 후속 문서 커밋으로 저장(사용자 요청, 푸시 안 함).
- 진행 상태: REQ-0001~0012 완료. 최신 [REQ-0012](tasks/REQ-0012/README.md) Health 화면 분리·화면 헤더(`view.header`)·Suite별 열 숨김(`src/view.ts`, `<dataDir>/view.json`, 대시보드 표시만) — 세션 [2026-12-12_203153_UTC_claude_f3a9de84](tasks/REQ-0012/sessions/2026-12-12_203153_UTC_claude_f3a9de84.md). 이전 [REQ-0011](tasks/REQ-0011/README.md) TestCase Health 진단(`src/health.ts`, CLI `health`, 대시보드 Health 열·필터·상세) + 2단계 JS/TS SAST 발견 정리·Coverage 칸 분류(CLI `coverage`·`not-applicable`, `data/coverage.json`, 대시보드 Coverage 화면) — 세션 [2026-12-12_005731_UTC_claude_c5723a94](tasks/REQ-0011/sessions/2026-12-12_005731_UTC_claude_c5723a94.md). [REQ-0010](tasks/REQ-0010/README.md) Suite 스냅샷은 `367c2eb`에 커밋됨. 기획 수정은 원문 보존 + `docs/plan/backlog.md` '2026-12-11 개정'·'2026-12-13 개정' 절.
- 결정 사항: `decisions.md` — TypeScript, Sheets 원본 + 양쪽 편집(필드 단위 3-way 병합), 서비스 계정(`keyFile`), 쓰기 평면·읽기 입체, 조각 1단계, 열 12개(ID·대/중/소분류·사전 조건·동작·기대 결과·테스트데이터·결과·비고·맥락·환경), 축=대·중·소분류·환경, 맥락=JSON 객체, CED는 `ced/`에 복사, 우선순위 1~6, 여러 시트 `sources`(2026-12-11). 2026-12-11 REQ-0003: History `<dataDir>/history/<ID>.jsonl`(Git 포함, Base와 분리), `executionColumns` 기본 결과, sync --apply 끝에 정의 변경만 Revision, restore는 JSON만, schemaVersion 1. 후속 순서: 웹 대시보드 → 대량 삭제 안전장치. REQ-0004: Sheets=동료 배포, 로컬 대시보드=사용자 작업대(병합 엔진 유지, 동료 수정은 Preview의 들어온 변경), 1차 범위 편집→Preview→적용·이력, 외부 웹 API 보류. REQ-0005: 대량 삭제는 개수 기준 `deleteGuard`(기본 5), 정확한 개수 확인. REQ-0006: CED 읽기 전용, 오류(없는 노트·형식·대소문자)/주의(모호·미확인 노트·CED에 없는 컬럼). REQ-0007: 대시보드는 설정 `sources`만 고침(단일 sheet 변환 안 함, 해제 시 데이터 보존), init은 미리 본 내용과 같을 때만 적용. REQ-0008: `clearGuard`(기본 5), 실행 값 열·열 이름 변경 제외. REQ-0011: DEPRECATED는 맥락 `status`(사용자 선택), STALE 해제 `reviewedAt`, 우선순위 DEPRECATED>BROKEN>CONFLICTED>STALE>UNVERIFIED>VALID, CONFLICTED는 시트를 읽었을 때만. REQ-0011 2단계: '적용 대상 아님'은 `<dataDir>/coverage.json`(사용자 선택), DEPRECATED는 coverage에서 세지 않음, SAST는 예외 없이 코드로(토큰 `timingSafeEqual`). REQ-0012: Health는 Health 화면에서(행 표 열 제거), 열 숨김은 Suite별 표시만·값 있으면 확인, 시트 읽기 버튼 보류(사용자).
- 완료한 변경: CLI(init·set-header·rename-column·sync·coverage·show), README, examples, ced/README, docs/plan(기획 원문·backlog). 커밋 후: 여러 시트 `sources`(config·sync·init·cli, `--source`), `test/sources.test.ts`, `examples/config.sources.json`, README 절. REQ-0003: checks.json(test·typecheck), `src/history.ts`, history·restore 명령, schemaVersion, executionColumns, `test/history.test.ts`, README "변경 이력·복원". REQ-0004: `serve`/`pnpm dev` 대시보드(`src/web/`), `src/preview.ts`, `src/providers.ts`, Preview 지문 검사(LocalChangedError, CLI 포함), `test/dashboard.test.ts`, README "로컬 대시보드". REQ-0005: `deleteGuard`, `--allow-deletes`, `MassDeleteError`, 대시보드 확인 칸. REQ-0006: `src/ced.ts`, `ced-check`·`refs`, `cedDir`, `test/ced.test.ts`. REQ-0007: 대시보드 `/api/init`·`/api/sources` 등록·해제, 시트·탭 화면. REQ-0008: `clearGuard`, `--allow-clears`, `MassClearError`, `test/clear.test.ts`, 대시보드 확인 칸. REQ-0011: `src/health.ts`, `test/health.test.ts`, context `status`·`reviewedAt` 검증, CedNote `updated`, CLI `health`, 대시보드 TC 목록 `health`·Health 열·필터·상세·도움말, README 'TestCase Health'. REQ-0011 2단계: server.ts 토큰 비교, snapshot.ts `isSnapshotId`, `src/coverage.ts` 분류·`coverage.json`, context `isDeprecated`, CLI `coverage`·`not-applicable`, 대시보드 Coverage 화면·API, `test/coverage.test.ts`, README 'Coverage'. REQ-0012: `src/view.ts`, server view API, 대시보드 화면 헤더·열 표시 메뉴·확인 모달·Health 화면, inspector·help, 시험 1개, README·backlog·decisions·context.
- 미커밋 파일·사용자 기존 변경: 커밋 후 남는 것은 미추적 `data/snapshots/`(사용자 대시보드 저장으로 보임, 커밋 여부 미정)와 `docs/ai/verification.json`(커밋하지 않음)뿐.
- 검증 명령·결과: (2026-12-12T20:56Z, REQ-0012 + Codex 분석 문서 포함 재실행, 결과 같음) `pnpm test` 79개 통과, `pnpm typecheck` exit 0, 하네스 `verify projects/tc-to-json` — unit tests·type check·**security 모두 passed**(JS/TS SAST 발견 0, 비밀값·Python SAST·pnpm audit 통과). 실제 동작 확인과는 별개.
- 실제 동작 확인: 실제 시트 연결·읽기·쓰기·양방향 sync(REQ-0002). 이력·restore(REQ-0003)와 대시보드(REQ-0004)는 파일 공급자 + headless 브라우저로만 확인(편집→Preview 칸 강조→적용→이력→restore, 페이지 오류 0). 대량 삭제 확인은 CLI·브라우저로 확인(REQ-0005). CED 검사·역조회는 합성 CED로 CLI 확인(REQ-0006). 탭 등록·해제·init과 대량 비우기 확인은 파일 공급자 + headless 브라우저·CLI로 확인(REQ-0007·0008). Health(REQ-0011): 실제 데이터 3 TC에 `health`·`health --sheet`(실제 시트 읽기만, 충돌 0, 모두 UNVERIFIED), 합성 픽스처로 여섯 상태 CLI·headless 브라우저(Preview 후 CONFLICTED) 확인. Coverage(REQ-0011 2단계): 실제 데이터는 축 값 없음(3 TC, 분류 0), 합성 픽스처로 CLI·headless 브라우저(지정·해제·축 바꾸기·TC 이동, 오류 0) 확인. REQ-0012: 예제 픽스처 + headless Edge로 화면 헤더 배치, 열 숨김(빈 열 즉시·값 있는 열 확인·취소·유지·모두 보이기·새로 고침 유지), Health 화면(칩·필터·상세) 확인, 오류 0.
- 실제 시트 데이터 행(2026-12-11, 사용자 입력 3행): 시트→JSON 생성·갱신, JSON→시트 행 추가·셀 수정, 충돌 시 양쪽 보존, 헤더 삭제 시 중단 확인(세션 기록에 상세).
- 미검증 항목·제약: 실제 dbviewer-tagger CED, 실제 시트에서 탭 생성·비우기 확인, 실제 시트에서 대시보드·history·restore, 여러 source 전환 화면, 실제 시트 sources, 수식·서식 셀, 429 재시도, 대량 TC 성능. 훅 신뢰는 사용자 구성. Health: 실제 CED `updated`로의 STALE, 실제 시트 충돌의 CONFLICTED, 대량 TC 목록 응답 시간. Coverage: 실제 데이터 분류(축 값 채운 TC 필요), 축 값이 많을 때 교차표. 열 숨김: 실제 시트 설정·여러 Suite 전환·좁은 화면.
- 시도했지만 안 된 것: REQ 기록 생성 때 `--project .`이 하네스 루트로 해석돼 하네스에 잘못 생긴 기록을 지우고 다시 만듦(하네스 측 변경 없음). 실제 실행 중 찾은 결함(BOM, 한글 조각 ID, 읽기 실패 JSON 삭제 오인, keyFile 혼동, 조각 탭 부재)은 모두 수정.
- 남은 작업: 실제 TC에 축 값(대·중·소분류·환경)과 맥락 근거를 채워 `health`·`coverage`를 실제로 써 보기, 실제 CED를 `ced/<제품>/`에 복사. 이후 새 REQ 후보:
  1. backlog 6 영향 분석·수정 제안(기획 7절 유지보수 모델: 외부 변경 → 영향 TC → 진단 → Before/After 수정안 → 승인 → 동기화).
  2. 대시보드 후보: CED 검사·역조회 화면, 중복 ID 화면, 충돌 해결 보조.
  3. Execution Record·Product Version(기획 3절), 맥락 키 `api`·`ui`·`requirements`(4절), SQLite 색인, 행 순서, 남은 확인 모달.
- 활성 작업: [REQ-0013](tasks/REQ-0013/README.md) 규칙 근거와 TC 연결·영향 식별(회복 흐름 1부) — 정의 확정·구현 전. 2부 [REQ-0014](tasks/REQ-0014/README.md) 수정안·검토·적용도 정의만 함. LLM 호출은 보류, REQ-0015에서 논의. 규칙은 별도 시트 탭, 규칙 단위 버전·의미/표현 분류(decisions 2026-12-13), 세션 [2026-12-12_205557_UTC_claude_3ef7ae15](tasks/REQ-0013/sessions/2026-12-12_205557_UTC_claude_3ef7ae15.md). 사용자 선택: 합성 정답 표본, 맥락 `requirements` 연결. 위 Codex 분석을 Claude가 평가해 범위를 줄인 결과. 선행 결함: `test/context.test.ts`가 `C:\data\history`에 씀.
- 다음 시작점: 새 대화에서 `/req` 이어가기 → REQ-0013 완료 조건 0부터. 미정: `C:\data\history` 시험 잔여 파일 삭제, `data/snapshots/` 커밋 여부. 보류 후보: 시트 현재 상태 읽기 버튼(화면 헤더). 그다음 REQ 선택(위 후보). 실제 TC는 맥락 근거·축 값이 없어 Health는 모두 UNVERIFIED, Coverage는 분류 0. `pnpm dev --config tc-to-json.config.json`. `git status`·`git log`로 대조.
