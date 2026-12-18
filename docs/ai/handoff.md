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

## 2026-12-16 Codex — REQ-0016 종료·커밋/푸시

- 사용자 요청으로 [REQ-0016](tasks/REQ-0016/README.md)을 완료 처리했다. [동일 세션](tasks/REQ-0016/sessions/2026-12-16_030007_UTC_codex_0ca28020.md)도 완료. 최종 기능은 아래 최신 구현 기록을 따른다.
- 기준 main `b4b31ad2dd94aaab2d46a1d21a3b1a26ca4d7a14`. REQ-0016 변경만 커밋·origin/main 푸시 대상으로 선택한다. 기존 REQ-0015 구현/문서·REQ-0014 이전 세션 수정·사용자 data/snapshots·로컬 verification은 제외하며 보존한다. 공통 파일은 인덱스에서 작업별 내용을 분리한다.
- 최종 작업 트리 검사는 102 pass·타입·보안 passed, 실제 브라우저 확인은 아래 기록. 분리한 커밋만의 검사는 임시 작업 폴더에서 별도로 수행한다. 커밋·푸시 실제 결과는 세션 종료 기록에 추가한다. 기존 REQ-0015 기록 중 세션은 이번에 임의 종료하지 않는다.
- 미구현/후속: 중앙 ID/DB 통합·드래그 다중 선택/삭제·추가 기능 역제안·로컬 작업 로그 확장. 이 작업은 종료하며 후속 요청 없이 구현하지 않는다.

## 2026-12-16 Codex — REQ-0016 선택 근거 진단 제거·탭 여백·드래그 유지

- CED·맥락·근거 미등록 자체를 Health 문제에서 제거. 입력한 형식/참조 오류·충돌은 유지. VALID는 ‘문제 없음’, UNVERIFIED는 ‘확인 전’/참고로 표현. 상세 탭 위 구분선·상하12px 패딩 추가, 도움말·README 갱신.
- 추가 버그: 텍스트 편집 드래그가 상세 안에서 시작해 밖에서 끝나면 click이 공통 조상에 발생해 닫히는 것을 Edge 실제 마우스로 재현. pointer down/up의 내부 경로를 기억해 그 제스처에서는 유지하고 다음 외부 클릭/명시적 닫기는 정상 동작하도록 수정. 임시 브라우저 검증 예외0.
- 이력 의견 요청에 현재 독립 history/<TC ID>.jsonl append-only 구조·동일ID 재생성 연결·다른ID 별개·sync/restore 기록 시점을 확인해 설명. 로컬 작업 로그를 sync Revision과 구분하는 방향은 제안이며 이력 정책 변경은 하지 않았다. 삭제/재생성 로그 보존 회귀1개 추가.
- 최종 verify04:41:50Z exit0(102 pass·skip0, 타입·보안passed). 기존 규칙 테스트의 근거 미등록 기대값을 새 기준에 맞춰 수정 후 통과. 임시 합성 dashboard/파일로 UI·드래그·이력 조회 확인, 실제 TC/Sheets 쓰기 없음. 임시 코드/데이터 정리, localhost4317 기존 dev 인자로 재시작.
- 동일 REQ-0016/세션·기존 변경 보존·커밋/푸시 없음. 사용자 새로고침 후 확인 대기. 상세는 [동일 세션](tasks/REQ-0016/sessions/2026-12-16_030007_UTC_codex_0ca28020.md).

## 2026-12-16 Codex — REQ-0016 우측 사이드바 내부 클릭 닫힘 수정

- 버그 원인: 탭 클릭이 renderDetail로 클릭 타깃 DOM을 제거한 뒤 document의 closest 판정이 바깥 클릭으로 오인. app.js에서 원래 이벤트 composedPath의 detail-wrap 포함 여부를 먼저 검사하도록 수정했다.
- Edge 합성 signin-001 dashboard에서 수정 전 편집 탭으로 재현, 수정 후 모든 탭·입력·라벨·배경·컬럼 JSON 유지 및 외부 클릭/닫기 버튼 정상 동작·값 불변·예외0 확인. 임시 코드/데이터 정리, 실제 TC·Sheets 쓰기 없음. 동일 REQ-0016/세션·기존 변경 보존·커밋/푸시 없음.
- localhost4317 정적 파일 변경이므로 새로고침 후 확인. 최종 자동 검사·handoff 결과는 [동일 세션](tasks/REQ-0016/sessions/2026-12-16_030007_UTC_codex_0ca28020.md)에 기록한다.

## 2026-12-16 Codex — REQ-0016 선택 셀 표시 확대

- 사용자 피드백으로 좌상단 삼각형을 1px에서 6px로 확대(style.css만). 데이터·기능 변경 없음. diff --check·localhost4317 CSS 제공 확인 통과. 이번 CSS 크기 변경 후 전체 verify·브라우저 시각 검증은 재실행하지 않았다. 동일 REQ-0016/세션 기록 갱신, 커밋/푸시 없음.

## 2026-12-16 Codex — REQ-0016 R+ 한 행 추가·빈 행 보존 고정

- 최신 사용자 고정 기획 구현: `< R+ >` 가운데 동일32px 버튼으로 행 하나 직접 추가. TC ID 외 값은 비움. 사용자가 실제 ID 기반 저장/동기화 구조 설명 후 TC ID 필요를 확인해 기존 자동 ID를 유지했고, 별도 rowKey 구조는 도입하지 않았다. 빈 행 정리 질문은 ‘위치와 관계없이 저장·유지’를 선택받아 자동 정리는 없다.
- 여러 행 추가 UI/API·수량 입력 폐기(/manage405), TC 관리는 목록만 유지. R+ POST /rows는 빈 본문만 허용하고 한 행 생성·추가 직렬화·이력/표시 순서의 ID 재사용 방지. view.json rowOrder로 끝 추가/재로딩 순서와 범위 번호 정합을 유지한다. 보호 시트 저장 확인 유지. 이전 기능 역제안·드래그 다중 선택은 보류.
- app.js/style/inspector·server/view·dashboard 회귀·README/context/decisions/REQ 기록 변경, 동일 REQ-0016/세션. 기존 미커밋 변경 보존·커밋/푸시 없음.
- 최종 verify04:29:46Z exit0(101 pass·skip0, 타입·보안passed). API 회귀로 앞/중간/뒤 빈 행 저장·불러오기 유지·bulk 거부·동시 추가·보호 확인 검사. Edge 임시 dashboard로 3버튼32px·일반모달 없이 한 행·끝 위치/재로딩·수량 없음·스냅샷 저장/JSON import 후 빈 행 보존·시트 불변·예외0 확인. 임시 코드/데이터 정리, 실제 사용자 TC·Sheets 쓰기 없음.
- localhost4317 기존 dev 프로세스만 원래 인자로 재시작. 사용자 새로고침 후 확인 대기. 상세는 [동일 세션](tasks/REQ-0016/sessions/2026-12-16_030007_UTC_codex_0ca28020.md). 기존 REQ-0015 미완료 기록은 보존.

## 2026-12-16 Codex — REQ-0016 TC 관리 추가·목록으로 정리

- 최신 요청 구현 완료, 사용자 확인 대기. 접두사 입력을 제거하고 중복 없는 TC-0001 형식 자동 ID로 1회 1~300행을 추가한다. 관리·확인 모달은 720×560 고정, 700행 목록 내부 스크롤·라벨 간격·패딩·추가/목록 구분선을 적용했다. 관리·우클릭·상세 편집의 수동 행 삭제와 직접 삭제 API를 제거(405)했다. sync/restore의 기존 가드는 보존한다.
- 사용자의 후속 이유는 드래그 다중 선택 후 삭제 구상이다. 드래그는 미구현. TC 관리의 공통 초기값·템플릿·목록 검색/바로가기와 표 선택 후 삭제·복제·비우기 분리는 제안이며 구현 합의가 아니다.
- app.js/style/server·dashboard 회귀·README/context/decisions/REQ 기록 변경, 동일 REQ-0016/동일 세션 사용. 기존 미커밋 변경 보존, 커밋·푸시 없음.
- 최종 verify 04:18:45Z exit 0(101 pass·skip 0, 타입·보안 passed). 임시 700행 dashboard+Edge에서 크기 고정·스크롤·패딩·301행 거부·자동 ID 충돌 회피·확인 전후·삭제 버튼 없음·기존 값/시트 보존·예외 0을 확인했다. 임시 코드·데이터 정리, 실제 사용자 TC·Sheets 쓰기 없음. localhost:4317은 원래 dev 인자로 재시작했고 HTTP 200을 확인했다. diff --check 통과, handoff-check는 기존 REQ-0015 미완료 세션 경고만 남았다. 상세는 [동일 세션](tasks/REQ-0016/sessions/2026-12-16_030007_UTC_codex_0ca28020.md).

## 2026-12-16 Codex — REQ-0016 표시 모달 크기 고정·헤더 다이어트

- 사용자 수정 구현: 기본 960×640 표시 모달 고정, 작은 viewport 안으로만 축소. 번호 목록 펼침/등록·체크박스 토글로 외형/위치 불변, 내부 스크롤. Column은 체크박스 복귀·토글 시 모달/스크롤 유지, Row 범위 등록 유지·목록 최대264px·간결한 기록/펼침 상태 보존. 과거 열 범위도 체크박스로 개별 표시 복원 가능.
- 사용자 헤더 선택 3·4·6 제외: TC 파일명/개수·세션 가져오기/복원·저장 안 된 변경 문구 제거. 브랜드·Suite·마지막 저장 이름/파일명·오른쪽 동작 버튼/변경 점·기존 파일 목록 툴팁은 유지한다.
- app.js/style.css/view.ts/dashboard 회귀·README/decisions·REQ 기록 변경. 동일 REQ-0016/동일 세션, 기존 미커밋 변경 보존·커밋/푸시 없음.
- 최종 verify 04:10:57Z exit0(101 pass·skip0, 타입·보안 passed). 임시 700행·스냅샷 dashboard+Edge로 모달 위치/크기 불변·번호 목록 스크롤·체크박스/Row 등록/펼침 유지·헤더 제외·소형 viewport 축소·예외0 확인. 임시 코드/데이터 정리. 실사용자 TC·Sheets 쓰기 없음. 700 초과 성능은 미검증.
- localhost:4317 기존 dev 프로세스를 원래 인자로 재시작해 서버 호환 변경 반영. 사용자 새로고침 후 확인 대기. 상세는 [동일 세션](tasks/REQ-0016/sessions/2026-12-16_030007_UTC_codex_0ca28020.md). 기존 REQ-0015 미완료 세션은 보존한다.

## 2026-12-16 Codex — REQ-0016 범위 숨김 모달·보호 시트

- 최신 요청 구현 완료, 동일 REQ-0016/동일 세션. 중앙 모달 좌 Column/우 Row의 N~N 범위 등록/해제·기존 개별 숨김 복원. view.json hiddenRanges에 당시 이름/TC ID targets 고정, 중첩 합집합 유지·목록 순서 변경 시 재확인·ID 열 보호.
- Google 전체 시트 보호(경고 포함)는 footer.sheets 주황색. state에 true/false/null, 조회 실패 차단. 시트 쓰기/init 적용 차단, 로컬 JSON 저장 요청마다 경고 후 이번 요청만 확인(내용·대상 결합·일회/만료·재사용 불가), 다음 저장 재확인. 사용자 확정 답변에 따른 정책이며 ZIP 내보내기 유지. 표시 설정은 TC 내용 변경이 아니므로 확인 제외. 외부 파일 편집 권한 차단은 아니다.
- provider/sheets/server/view, app/style/inspector, dashboard/protection 테스트, README/context/decisions/REQ 기록 수정. main `b4b31ad`와 기존 미커밋 변경 보존, 커밋/푸시 없음.
- 최종 verify 04:02:11Z exit 0: 101 pass·skip 0, 타입·보안 passed. Edge 임시 보호 dashboard로 중앙분할/등록/해제·주황탭·저장 확인/취소/X·초안 복구·내보내기·시트 불변·예외0 확인. 임시 코드·데이터 정리.
- localhost:4317 원래 dev 인자로 재시작, 실제 Google 메타데이터 조회 HTTP200(source 1·전체보호0·미확인0), 비밀값/시트명/TC내용 출력 없음. 실보호 시트에 쓰기·실제 보호설정 변경·실 TC변경 시험 없음. 부분 셀 범위 보호와 실제 원격 권한 쓰기는 미검증. 상세는 [동일 세션](tasks/REQ-0016/sessions/2026-12-16_030007_UTC_codex_0ca28020.md). 사용자 새로고침 후 확인 대기.

## 2026-12-16 Codex — REQ-0016 행·컬럼 관리 및 선택 셀 표시

- 동일 REQ-0016/동일 세션 사용. UI 구현 완료·사용자 확인 대기. main `b4b31ad2dd94aaab2d46a1d21a3b1a26ca4d7a14`, 기존 미커밋 REQ-0015·스냅샷 보존, 커밋/푸시 없음.
- 열/행 표시: Suite view.json hiddenColumns·선택적 hiddenRows(TC ID), 원본을 지우지 않는 숨김/복원. 컬럼 클릭은 우측 공통 설정 JSON(인증정보 제외), 더블 클릭/우클릭은 입력 후 확인/취소. 이름 변경은 모든 Suite 로컬 필드·공통 설정·축/맥락/실행 열·ID 열 설정·숨김 이름 갱신, 값 보존·충돌 시 사전 거부. 실제 Sheets 헤더·과거 이력/스냅샷은 자동 수정하지 않는다.
- TC 관리: 1회 1~300행 추가(ID 접두사+순번, 전체 Suite 상한 아님), 전체 목록 N~N행 삭제·대상 ID 확인 모달. 확인 후 데이터가 바뀌면 재확인 요구. 로컬 JSON만 변경. 접힌 sidebar 38px·화면 문구 숨김·28px 정사각 버튼·독립 위젯 상위 표시. 관리 구현/검증 뒤 사용자 순서 요청대로 셀 좌상단 1px 검정 직각삼각형 추가.
- 변경: view.ts/server.ts, web/static 5개, dashboard 회귀 3개, README/context/decisions·작업 기록. API는 기존 토큰/Host 검사 유지. 새 외부 의존성 없음. 같은 폴더 CLI/sync 동시 사용 금지 유지, 중단 시 원자적 트랜잭션 보장은 없다.
- 최종 verify 03:49:33Z exit 0: 98 pass·skip 0, 타입·보안 passed. Edge 임시 합성 dashboard로 숨김 reload·컬럼 JSON/rename 확인·TC 관리 확인/취소·sidebar/위젯/marker 확인, 예외 0. 여러 Suite·300 경계는 API 회귀로 확인. 실사용자 TC·실제 Sheets 쓰기 시험 없음. 임시 코드·데이터 정리.
- localhost:4317 확인된 기존 dev 프로세스만 원래 인자로 재시작해 새 API HTTP 200 확인. 사용자 새로고침 후 확인. 다음은 사용자 피드백, 실제 Sheets 헤더 정합은 필요 시 별도 범위. 상세는 [동일 세션](tasks/REQ-0016/sessions/2026-12-16_030007_UTC_codex_0ca28020.md). 기존 REQ-0015 미완료 세션은 보존한다.

## 2026-12-16 Codex — REQ-0016 셀 직접 편집·키 조작 확정

- 최신 사용자 확정: Enter 반영, Shift+Enter 줄바꿈, Tab 반영 후 다음 셀(Shift+Tab 이전). Esc·바깥 UI 클릭 취소. 감싸는 div/카드·수정/취소 버튼 제거, TD에 textarea 직접 배치·셀 글꼴/좌측 정렬·자동 높이. 편집 시 상세 닫힘 유지. 바깥 클릭은 취소만 처리해 상세가 다시 열리지 않는다.
- Tab은 화면에 보이는 편집 가능 셀 순서, ID/Rev 제외, 행 경계 이동. 끝은 반영 후 종료. 기존 로컬 JSON 저장 방식·최신 셀 대조 유지. app.js·style.css·inspector.js 변경. 동일 REQ-0016·세션 사용, 커밋/푸시 없음.
- 임시 dashboard와 headless Edge 실제 키로 Enter·Shift+Enter·Tab/Shift+Tab·행 경계·ID 건너뛰기·Esc·외부 클릭 취소·단일 필드 보존·시트 불변·예외 0 확인. 사용자 데이터·Sheets 쓰기 없음. IME 실제 조합·모바일 키보드 미검증. 검증 코드·임시 데이터 정리.
- localhost:4317 새로고침 후 사용자 확인 대기. 이전 편집 버튼/단축키 설명은 과거 구현이다. 최종 자동 검사·handoff-check 결과는 동일 세션에 기록한다.

## 2026-12-16 Codex — REQ-0016 인라인 셀 편집으로 전환

- 최신 사용자 요구에 따라 앞선 모달 셀 편집을 인라인 textarea로 교체. app.js·style.css·inspector.js 변경. 편집 시작 시 상세 닫기, 편집 중 타 셀 클릭으로 상세 열림 차단, 좌측 정렬·Enter 줄바꿈, 수정/Ctrl+Enter·취소/Esc 제공. 우클릭 최상단 편집은 클릭한 셀 대상(ID·Rev 비활성). 편집기 안 우클릭은 기본 텍스트 메뉴 유지.
- 같은 REQ-0016·동일 세션 사용. 기존 미커밋 변경 보존·커밋/푸시 없음. 저장은 로컬 JSON만, 시트는 기존 Preview→적용. 편집 중 다른 작업은 수정/취소 후 가능하고 좌측 접기·검사는 유지.
- 확인: 별도 임시 dashboard와 Edge 실제 클릭·키 입력으로 인라인/모달 없음·상세 닫힘·타 셀 클릭 잠금·좌측 정렬·줄바꿈·단일 필드 수정·취소·우클릭 편집 대상·시트 불변·예외 0 확인. 실제 사용자 데이터·Sheets 쓰기 없음. 임시 검증 코드·데이터 정리.
- 최종 verify 03:31:23Z exit 0(95 pass·skip 0, 타입·보안 passed). localhost:4317 새로고침 후 사용자 확인 대기. 상세 기록은 [동일 세션](tasks/REQ-0016/sessions/2026-12-16_030007_UTC_codex_0ca28020.md). 기존 REQ-0015 미완료 세션은 보존한다.

## 2026-12-16 Codex — REQ-0016 셀 수정·상세 외부 클릭 후속

- 사용자 후속 요청 구현: sidebar.right 밖 UI 클릭 시 닫기, 다른 TC 클릭은 해당 상세로 전환. 첫 클릭은 상세 유지, 비-ID 셀 더블 클릭은 해당 셀만 수정하는 창(수정·취소, 로컬 JSON만). app.js·inspector.js 변경, 기존 변경 보존·커밋/푸시 없음. 작업·세션은 아래 REQ-0016 동일 링크.
- 첫 클릭이 셀 DOM을 다시 만들면 dblclick이 끊기므로 선택 클래스만 갱신하도록 수정했다. 저장 전 최신 행을 조회해 다른 필드 보존·해당 셀 변경 시 거부. 기존 PUT의 동시 쓰기 원자성까지 보장하지 않는다.
- 검증: 별도 임시 dashboard/MemoryProvider와 headless Edge 네이티브 클릭으로 열기·외부 닫기·더블 클릭·취소·여러 줄 수정·다른 필드 보존·시트 불변 확인, JS 예외 0. 임시 코드·데이터 정리. 실제 사용자 데이터·Sheets 쓰기 없음.
- 최종 verify exit 0(95 test·skip 0, 타입·보안 passed, 03:25:45Z). localhost:4317 새로고침 후 사용자 확인 대기. 기존 REQ-0015 미완료 세션은 보존.

## 2026-12-16 Codex — REQ-0016 작업대 UI 개선 구현

- 작업·세션: [REQ-0016](tasks/REQ-0016/README.md), [동일 Codex 세션](tasks/REQ-0016/sessions/2026-12-16_030007_UTC_codex_0ca28020.md). 요청한 UI 구현 완료, 사용자 확인 대기. 앞선 대기 요청 뒤 사용자가 구체적인 UI 구현을 요청하여 해당 범위를 재개했다.
- 기준: main `b4b31ad2dd94aaab2d46a1d21a3b1a26ca4d7a14`. 기존 REQ-0015 코드·문서·스냅샷 등 변경 보존. 이번 제품 변경은 web/static 5개 파일만. 커밋·푸시 없음.
- 변경: 화면 제목 우측 접기/펼치기·독립 UI 검사 버튼, 상태줄 위 시트 전환 바, 표 내부 양축 스크롤·컬럼 헤더 고정, 검색/새 TC/개수를 view.header로 이동, 우클릭 안내·작업대 문구 제거, 중앙 Suite·TC 파일·마지막 저장·세션 가져오기/복원 출처 표시. 데이터 저장 방식 변경 없음. 출처는 단일 원본 파일로 오표기하지 않으며 세션 출처는 새로고침 후 지속하지 않는다.
- 자동 검사: 최종 verify projects/tc-to-json exit 0(95 test·skip 0, 타입·보안 passed), node --check·diff --check 통과. 최초 sandbox audit 불완전 보고서 실패는 권한 실행에서 해결했다.
- 실제 확인: headless Edge로 접기/펼치기·검사 ON/OFF·도구 위치·시트 바·중앙 표시, DOM 합성 200행×20칸의 양축 스크롤·컬럼 헤더 고정, 600px 화면 가로 넘침 없음, JS 예외 0. 임시 브라우저 검증 코드 삭제. 사용자 데이터·Sheets 쓰기 없음. 실제 import/restore 새 표시와 다수 Suite 전환은 브라우저 미검증.
- 다음 시작점: localhost:4317 새로고침 후 사용자 배치 피드백. 중앙 DB·ID 통합은 별도 기획으로 유지. 기존 REQ-0015 세션 미완료는 이번에 변경하지 않는다.

## 2026-12-16 Codex — REQ-0016 사용자 테스트 후 논의 대기

- 작업·세션: [REQ-0016](tasks/REQ-0016/README.md), [Codex 세션](tasks/REQ-0016/sessions/2026-12-16_030007_UTC_codex_0ca28020.md). 상태 보류. 사용자가 직접 테스트한 뒤 논의하자고 요청하여 추가 질문·구현을 멈춘다.
- 목표·우선순위: tc-to-json 사용성 및 TC와 웹 연결의 문제 여부 대조. UI 요소↔TC↔자동화 테스트 연결, 신규·기존 UI의 ID 변경·누락을 Claude Code가 감지해 제안하는 과정은 후속 관심사. Hermes-agent/rusty-design 중 어디에 붙일지는 미정이며 지금 구현하지 않는다. 대조할 정확한 범위도 사용자 테스트 후 구체화한다.
- 기준·변경: main `b4b31ad2dd94aaab2d46a1d21a3b1a26ca4d7a14`. 기존 REQ-0015 구현·문서 및 스냅샷 등 미커밋 변경을 보존. 이번 변경은 REQ-0016 작업·세션 및 이 인수인계뿐. 제품 코드 변경·커밋·푸시 없음.
- 확인: req-help/list/new·프로젝트 --plain 성공, 필수 문서·Git 상태 확인. CodeGraph로 웹 목록·TC 모델의 초기 구조만 열람. 브리지 출력은 실제 훅 활성 증거가 아니다. 구현 전이므로 verify·보안·제품 동작 검사는 실행하지 않음.
- 실패·다음 시작점: Git 전역 ignore 접근 경고가 있었으나 상태·HEAD 조회 성공. 연결 실패 없음. 사용자 테스트 결과를 기다린 뒤 관찰된 불편·불일치를 논의한다. handoff-check 결과는 세션에 기록한다.

## 2026-12-13 Codex — REQ-0015까지 제품 역할·기대치 후속 검토(RE​​Q 기능 사용 안 함)

- 목표·상태: 사용자가 REQ-0015까지 변경을 검토하고 TC 설계·회복·관리와 TMS/Sheets 일원화의 역할·기대치를 논의해 달라고 요청했다. 검토 완료, [후속 분석](../plan/2026-12-13-req15-product-review.md)에 현재 구현·기대치·재현 결과를 기록했다. 새 구현 요구사항이나 확정 결정은 아니다.
- 기준: `main`, HEAD `b4b31ad`. 시작 시 기존 REQ-0015 구현·문서, handoff·REQ-0014 세션 수정, 미추적 스냅샷·verification 등이 있었으며 보존했다. 이번 변경은 후속 분석 신규와 이 섹션 추가뿐이다. 제품 코드 변경·커밋·푸시 없음.
- 결론·제안: 규칙별 버전·TC 검토 연결·수정안·작업 묶음이 생겨 TC 정의·검토·회복을 중심으로 하는 TMS의 기반이 됐다. 일원화는 TC 식별·정의 버전·검토 흐름과 외부 도구의 연결로 정의할 것을 제안. 결정/상태 모델을 통한 설계와 TC Revision·제품 버전에 연결된 실행 기록은 남은 범위. LLM 직접 호출 안 함이라는 기존 결정 유지.
- 검증: `pnpm.cmd test` 95개 통과·skip 0, `pnpm.cmd typecheck` exit 0. 임시 합성 lockout 표본에서 기본 묶음의 PW-02·AD-02 누락과 `--all` 포함 확인. 추가 재현: 묶음 생성 후 propose 전에 사람이 바꾼 TC를 오래된 before 없는 초안이 현재 기준으로 등록·승인하여 교체할 수 있음. 규칙 삭제는 impact review로 잡히지만 해당 규칙을 근거로 한 deprecate는 명시 참조 시 등록 거부·기본 참조 시 승인 차단. 재현 데이터는 이번에 만든 OS 임시 폴더만 사용하고 경로 확인 후 정리했다.
- 실제 동작·미검증: 이번 실행은 합성 파일 공급자·코어 함수만. 실제 Sheets·제품·브라우저·외부 TMS·LLM 호출 및 보안 재실행 없음. 기존 verification의 보안 통과 기록과 이번 검토를 구분한다. 정답표·기존 초안을 읽었으므로 이번 세션은 블라인드 초안 평가로 사용할 수 없다.
- 남은 작업·다음 시작점: 사용자와 역할·기대치를 논의한다. 구현 후보는 묶음 생성~초안 등록 간 TC/규칙 기준 보존, 삭제 규칙에 따른 폐기·연결 전환 처리, 실제 기능 소표본의 설계/회복~재실행. 상세는 분석 문서. 아래 Claude의 REQ-0015 미커밋 상태·후속 제안은 보존한다. handoff-check는 기록 후 실행하며 새 분석 문서로 기존 자동 검증 지문과 차이가 날 수 있어 이를 최신 자동 검증으로 간주하지 않는다.

## 2026-12-13 Claude — REQ-0015 LLM 호출 여부: 호출 안 함, 초안 묶음·채점 완료

- 활성 작업·세션: [REQ-0015](tasks/REQ-0015/README.md) 완료, 세션 [2026-12-12_215019_UTC_claude_720e9ce5](tasks/REQ-0015/sessions/2026-12-12_215019_UTC_claude_720e9ce5.md). 계획·역제안: [LLM 활용 계획](../plan/2026-12-13-llm-usage-plan.md).
- 기준: `main`, HEAD `b4b31ad`(REQ-0014, origin 푸시됨). 시작 시 미커밋 handoff·REQ-0014 세션 기록 수정과 미추적 `data/snapshots/`·`verification.json`이 있었고 보존.
- 결정: 도구는 LLM을 호출하지 않는다(사용자). `draft-context` 묶음(맥락·실행 값 열 제외 = 외부 전송 범위 기준) + `proposals-eval` 채점(정답표 `accept`). decisions 2026-12-13 'LLM 호출'.
- 변경(미커밋): 새 `src/drafting.ts`·`test/drafting.test.ts`·계획 문서·REQ-0015 기록, 수정 `src/cli.ts`·`examples/lockout/answers.json`(accept)·README·decisions·context.
- 검증: `pnpm test` 95개 통과·skip 0, 하네스 `verify projects/tc-to-json` exit 0(test·typecheck·security passed).
- 실제 동작: 합성 표본 CLI로 채점(REQ-0014 초안 10/10, 자기 채점)과 묶음(기본 영향 TC 8/10 — PW-02·AD-02 누락, `--all` 10/10) 확인. 블라인드 초안·실제 데이터는 미검증.
- 다음 시작점: 계획 7절 — 새 대화나 Codex에서 묶음만으로 블라인드 초안 → 채점(Codex 검토 겸 제안). 이후 역제안 A(묶음 범위 보강) 또는 B(연결 검토) 새 REQ. 커밋은 사용자 요청 시 `(REQ-0015)`.

## 2026-12-13 Claude — REQ-0013 커밋·푸시, REQ-0014 수정안 검토·적용 완료

- 활성 작업·세션: [REQ-0014](tasks/REQ-0014/README.md) 완료, 세션 [2026-12-12_213638_UTC_claude_de40a73b](tasks/REQ-0014/sessions/2026-12-12_213638_UTC_claude_de40a73b.md). 다음 후보는 REQ-0015(LLM 호출 여부 논의, 아직 기록 없음).
- 기준: `main`, HEAD `870e79d`(REQ-0013 커밋, 사용자 요청으로 origin/main 푸시 완료 `5aed946..870e79d`, Claude trailer 확인). 그 뒤 변경은 모두 미커밋.
- 변경(미커밋): 새 `src/proposals.ts`·`test/proposals.test.ts`·`examples/lockout/proposals.draft.json`·REQ-0014 세션·unverified, 수정 `src/cli.ts`(propose·proposals·approve·reject)·`src/web/server.ts`·`src/web/static/*`('수정안' 화면)·README·decisions·context, REQ-0013 세션 기록(커밋·푸시 결과).
- 결정: decisions 2026-12-13 '수정안 형식·저장', '수정안 검토·적용'(초안 + propose가 기준 고정, 승인 = 통째 적용·로컬 JSON만, TC 내용·Revision·규칙 버전이 바뀌면 거부).
- 검증: `pnpm test` 92개 통과·skip 0, `pnpm typecheck` exit 0, 하네스 `verify projects/tc-to-json` exit 0(test·typecheck·security passed).
- 실제 동작: 합성 표본으로 CLI(propose→승인→손으로 TC 수정 후 승인 거부·JSON 그대로→거절)와 headless Edge '수정안' 화면(After 수정 승인·거절·판단 보류 비활성, 오류 0) 확인. 시험으로 13개 승인 후 다시 볼 TC가 판단 보류 LG-13만 남고 sync가 시트에 반영됨을 확인.
- 미검증: [REQ-0014 목록](tasks/REQ-0014/unverified.md), [REQ-0013 목록](tasks/REQ-0013/unverified.md). 실제 Google Sheets, 다수 Suite·대량, After 품질 채점 없음.
- 커밋·푸시: 사용자 요청으로 `b4b31ad`(REQ-0014) 커밋, origin/main 푸시 완료(`870e79d..b4b31ad`). 이 기록 갱신만 미커밋.
- 다음 시작점: REQ-0015(LLM 호출 여부 논의)를 `/req`로 새 작업 생성. Codex 검토 제안. `data/snapshots/` 커밋 여부 미정.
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

## REQ-0016 후속: ID 기획 검토·dev 접속

사용자 요청으로 ID 기획의 역할 분리·감지 근거·검토 흐름을 [검토 문서](tasks/REQ-0016/id-planning-review.md)에 기록했다. 구현 결정은 아니다. 기존 dev 서버의 http://localhost:4317 및 /inspector.js HTTP 200 확인. 신규 실행은 포트 점유로 종료했으며 기존 서버 유지. 제품 코드 변경·커밋·푸시 없음. 사용자 테스트 후 논의 대기는 유지한다.
