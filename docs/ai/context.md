# 프로젝트 맥락

REQ-0016 최신 고정 기획: 하단 도구 `< R+ >`의 R+로 행 하나만 추가(각32px). 수량 입력·여러 행 추가 UI/API는 폐기, TC 관리는 목록만 유지. TC ID 자체가 기존 파일/동기화 식별 기준임을 설명했고 사용자는 이에 ID 유지 필요를 확인했다(별도 rowKey 구조를 도입한 것이 아님). ID 외 빈값 행도 저장하고 위치와 무관하게 저장/불러오기 시 자동 삭제하지 않는다. view.json 선택적 rowOrder로 R+ 행의 끝 위치를 유지한다. 앞선 TC 관리 1~300행 설명은 과거 기획이다.

REQ-0016 최신 TC 관리: ID 접두사 입력 제거·TC-0001 형식의 중복 없는 ID 자동 생성·1회1~300행 추가와 목록만 유지. 관리/확인 모달은 기본720×560 고정·내부 목록 스크롤·입력 간격/패딩 정리. TC 관리/우클릭/상세 편집의 수동 행 삭제와 관리 delete·단일 TC DELETE API는 제거(405). 기존 sync/restore의 데이터 동작과 안전 가드는 유지한다. 드래그 다중 선택은 사용자 후속 구상이며 아직 구현하지 않았다. 아래 이전 add/delete 설명은 과거 범위다.

REQ-0016 범위/보호 후속: view.json hiddenRanges에 columns/rows·등록 당시 from/to·targets·id를 기록한다. /view/ranges의 목록 지문으로 범위 등록의 순서 변경을 검사한다. 보호 메타데이터는 TableProvider.sheetProtection, SheetsProvider의 전체 시트 protectedRanges(경고 포함) 조회로 확인한다. state에 protected true/false/null을 노출한다. 앱 API는 보호 시트 JSON 변경마다 요청 내용·대상에 결합된 일회 확인을 요구하고, 시트 반영과 미확인 상태는 예외 허용 없이 차단한다. Google 쓰기 공급자도 전체 시트 보호를 다시 확인한다. ZIP 내보내기는 기존대로다.

REQ-0016 UI 후속: 열/행 표시는 Suite view.json의 hiddenColumns·선택적 hiddenRows(TC ID)로 관리한다. 컬럼 GET/POST /api/columns는 인증정보 제외 메타데이터와 공통 로컬 이름 변경(전체 Suite), POST /api/sources/:i/manage는 add/delete와 ids의 사전 확인·내용 지문 일치 시 적용(추가 1회 최대 300행)을 제공한다. 실제 Sheets 헤더·과거 이력은 이름 변경으로 수정하지 않는다. 전체 행 번호/ID를 관리창에서 확인하며 검색·숨김과 별개다.

프로젝트 소유자가 채운다. 모르는 항목은 추측하지 않는다.

- 목적: QA TestCase의 개별 Row를 JSON으로 파싱하고, 이 JSON 상태로 TestCase를 작성·유지보수·복구·개선한다.
- 주요 경로와 구조: TypeScript(Node 22.18+ 직접 실행, 빌드 없음). `src/`(model·table·merge·store·sync·fragments·coverage·provider·sheets·config·cli), `test/`, `examples/`, `data/tcs/`(행 JSON), `data/.sync/base.json`(마지막 동기화 상태, 병합용·Git 제외), `data/history/<ID>.jsonl`(복원용 TC Revision, Git 포함), `ced/<제품>/`(복사해 둔 CED). 원본은 Google Sheets, 인증은 서비스 계정.
- 개발 실행 명령: `pnpm install`, `node src/cli.ts sync [--apply] --config <설정>`, `coverage <축A> <축B>`, `show <ID>`, `history <ID> [--rev N]`, `restore <ID> --rev N [--apply]`, `serve [--port 4317] [--dev]`(`pnpm dev` = `serve --dev`, 로컬 대시보드 `src/web/`, 탭 등록·해제·init 포함, dev 모드만 UI 검사기 `inspector.js`), `ced-check`, `refs <컬럼|테이블|노트>`, `health [--sheet] [--all]`(TC 품질 상태 진단 `src/health.ts`, 대시보드 Health 화면), `coverage <축A> <축B>`·`not-applicable <축A> <축B> <값A> <값B> [--reason] [--remove]`(칸 분류, `<dataDir>/coverage.json`, 대시보드 Coverage 화면)(대시보드 열 숨김은 Suite별 `<dataDir>/view.json`, 표시만)(Suite 스냅샷은 대시보드 '저장', `src/snapshot.ts`, `<dataDir>/snapshots/` Git 포함)(`src/ced.ts`, 설정 `cedDir` 기본 `ced`). 규칙(설정 `rules`, `src/rules.ts`, `<dataDir>/rules/`): `rules`·`classify`·`impact`·`link`·`review`·`link-candidates`·`rules-eval`, 대시보드 "규칙 영향" 화면. 합성 표본 `examples/lockout/`(`node examples/lockout/setup.ts <빈 폴더> --classify`). 수정안(`src/proposals.ts`, `<Suite dataDir>/proposals/`): `propose`·`proposals`·`approve`·`reject`, 대시보드 "수정안" 화면, 표본 초안 `examples/lockout/proposals.draft.json`. 초안 묶음·채점(`src/drafting.ts`, LLM 호출 없음): `draft-context [--all] [--out]`·`proposals-eval <정답표> <초안>`, 계획 `docs/plan/2026-12-13-llm-usage-plan.md`. 대량 삭제는 `sync --apply --allow-deletes N`(설정 `deleteGuard`, 기본 5), 대량 비우기는 `--allow-clears N`(설정 `clearGuard`, 기본 5). 설정 예시는 `examples/`.
- 검사·테스트 명령: `pnpm test`(node --test), `pnpm typecheck`(tsc). `docs/ai/checks.json`에 test·typecheck·security 등록(2026-12-11, REQ-0003). 하네스 `verify`의 security는 JS/TS SAST 포함 통과(2026-12-12, REQ-0011에서 발견 3건을 코드로 해결).
- 프로젝트 고유 규칙: 쓰기 평면·읽기 입체, 조각 참조 1단계, 필드 단위 3-way 병합, 시트 행 자동 삭제 금지, 서비스 계정 키는 저장소 밖(`*.key.json`·`.secrets/`·`tc-to-json.config.json` Git 제외). 결정은 decisions.md.
- 공유 DB·포트 등 외부 자원: Google Sheets API(서비스 계정). 맥락 문서는 별도 저장소 dbviewer-tagger가 만드는 CED(읽기 전용 참조 후보).
