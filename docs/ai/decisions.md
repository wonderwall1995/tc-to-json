# 결정 사항

## DEC-0001 — DB 정의 기반 테스트데이터 보완 범위

- 날짜: 2026-12-18
- 상태: 유효
- 대체 대상: 없음(신규 기능 기획)
- 근거: REQ-0017 사용자 답변.
- 변경 전후·이유: 기존에는 DB 정의 자동 보완 기능이 없었다. 첫 대상은 PostgreSQL이며 TC에 기재한 필드만 찾아 정의를 붙인다. firstname·lastname만 적었다면 phonenumber는 추가하지 않는다. 사용자 예시의 보완 범위를 명확히 했다.
- 제품 구현·연결 주체·메타데이터 저장 구조·표시/갱신 정책은 미확정. [기획](tasks/REQ-0017/design.md).

## DEC-0002 — DB 보완 기획 보관·구현 보류

- 날짜: 2026-12-18
- 상태: 유효
- 대체 대상: 없음. DEC-0001의 기능 범위는 향후 구상으로 유지한다.
- 근거: REQ-0017 후속 사용자 요청.
- 변경 전후·이유: 기획 추가 논의에서 기획 보관·구현 보류로 전환한다. DB 접속 구현이 현재 필요에 비해 과하다는 사용자 판단에 따라 기획 문서만 커밋하고 종료한다. 향후 명시적인 재개 요청 전까지 DB 연결·의존성 추가·기능 구현을 진행하지 않는다.

지속할 결정만 날짜·이유와 함께 기록한다. 아직 합의하지 않은 제안을 확정 사항으로 쓰지 않는다.

- 2026-12-10: 구현 언어는 TypeScript로 한다. 사용자 지정.
- 2026-12-10: TestCase 원본은 Google Sheets를 기준으로 한다. 사용자 지정. 컬럼 구성은 미정.
- 2026-12-10: 원본(source of truth)은 Google Sheets로 한다. 사용자 지정. JSON은 시트에서 파생한 행 단위 사본이다.
- 2026-12-10: Sheets 인증은 서비스 계정으로 한다. 사용자 지정. 개인 Google 계정(회사 계정 아님) 기준.
- 2026-12-10: TC 구조는 "쓰기는 평면(시트 1행 = JSON 1개, 숨은 상속 없음), 읽기는 입체(축 열로 자르고 교차)"로 한다. 반복 조각은 1단계 ID 참조만 허용. 사용자 합의(REQ-0001 design.md 개정 1).
- 2026-12-10: 사람은 Sheets와 JSON을 모두 수정할 수 있다. 동기화는 마지막 동기화 상태(base)를 기준으로 필드 단위 3-way 병합하며, 같은 필드를 양쪽에서 다르게 바꾸면 충돌로 보고하고 자동으로 덮어쓰지 않는다. Sheets는 게시·공유 기준본으로 유지한다. 요구는 사용자, 병합 방식은 Claude 결정.
- 2026-12-10: CED 파일은 tc-to-json 저장소 안(`ced/<제품>/`)으로 복사해 사용한다(수동 또는 dbviewer-tagger 전송). 외부 저장소 경로를 직접 읽지 않는다. 사용자 지정.
- 2026-12-10: 의존성 선택은 Claude에 위임. 런타임 의존성은 최소로 한다(google-auth-library + REST 직접 호출).
- 2026-12-10: TC 자동 작성 기능은 후속 작업. 대상 저장소를 clone해 쓰며, 토큰 사용을 줄이기 위해 정적 추출 우선·변경분만·컬럼별 CED 노트만 주입·내용 해시 캐시·예산 상한을 기본 원칙으로 한다.
- 2026-12-10: 실제 시트 TC 탭 열은 사용자 기존 헤더 `ID | 동작 | 기대 결과 | 비고 | DB 컬럼`을 유지하고 축 열 `기능 | 조건 | 환경`만 끝에 추가했다. 축 = 기능·조건·환경·DB 컬럼. 사용자 선택. 열 정의는 로컬 설정(columns·axes)에 있고, 열 구성 최종 확정은 여전히 사용자와 논의 대상.
- 2026-12-10: 축은 사용자가 실제로 보는 기준인 플랫폼·화면으로 한다(기능·조건은 동작·기대 결과와 겹쳐 제외, 열 이름을 바꿈). 환경 열은 유지. 사용자 지정.
- 2026-12-10: "DB 컬럼" 열을 "맥락"으로 바꾸고 칸에는 JSON 객체를 넣는다. 형식: {"db": ["테이블.컬럼"], "ced": ["CED 키"], 그 밖의 자유 키}. 잘못된 맥락은 sync에서 경고만 하고 막지 않는다. JSON 파일에도 문자열(셀 원문)로 저장한다. 요구는 사용자, 형식은 Claude 제안.
- 2026-12-10: TC 열 = ID | 대분류 | 중분류 | 소분류 | 사전 조건 | 동작 | 기대 결과 | 테스트데이터 | 결과 | 비고 | 맥락 | 환경(이 순서). 축 = 대·중·소분류, 환경. 환경은 실행 환경(localbackend/dev/live 등) 기록용. 플랫폼·화면 열은 제거. 사용자 지정. 열은 이름으로 찾으므로 순서는 시트에서 바꿔도 된다.
- 2026-12-10: 장기 목적은 동기화가 아니라 테스트 자산의 지속적 유효성 유지다. TC 품질 상태(Health)는 제품 테스트 결과(Pass/Fail)와 구분하며, 가능하면 진단으로 산출하고 사람이 관리할 필드를 늘리지 않는다. 사용자 기획(`docs/plan/2026-12-10-additional-planning.md`).
- 2026-12-10: 결과 열은 유지하되 실행 결과 변경을 TC 정의 변경과 구분할 수 있게 한다. Schema Version·TC Revision·Product Version을 구분하고, Base(병합용)와 History(복원용)의 책임을 분리한다. 사용자 기획.
- 2026-12-10: 맥락 JSON은 외부 프로젝트와 TC를 잇는 인터페이스다. 지금은 db·ced, api·ui·requirements는 후속. coverage 빈 칸은 확정 결손이 아니라 누락 후보다. 사용자 기획.
- 2026-12-10: 우선순위 1 실제 데이터 행 동기화 검증(REQ-0002), 2 검사 등록·Git 기준점, 3 변경 이력·복원, 4 CED 참조 검증·역조회, 5 Health 진단, 6 변경 영향·수정 제안. 후속은 각각 독립 REQ로 만들고 일괄 구현하지 않는다. 기능 수보다 완결된 시나리오·실제 검증을 우선한다. 사용자 기획, 목록은 `docs/plan/backlog.md`.
- 2026-12-11: 여러 시트 등록. 설정 `sources: [{key, sheet, spreadsheetId?}]`로 여러 탭·여러 스프레드시트 파일을 함께 관리한다(사용자 요구: 파일·탭 둘 다). source별 JSON·base 분리(`data/sources/<key>/`), 한 source의 충돌·차단이 다른 source를 막지 않는다. 열 구성·축·맥락 열·조각 탭은 공유. ID는 source 간 중복 시 경고만(`<key>/<ID>`로 구분). 기존 `sheet` 단일 설정과 `data/tcs/` 위치는 그대로 유지. 시트 데이터는 사용자가 직접 입력해 검증(방법 A). 형태는 사용자, 세부는 Claude 제안.
- 2026-12-11: '회복'의 뜻(사용자 정의): TC가 깨진 상태에서 JSON 쪽에 기획 내용 등을 보완하고, 그 JSON을 기존 TC 시트에 적용하는 것(JSON→JSON 보완 후 시트 적용). 지워진 시트를 JSON으로 다시 채우는 것(재적재)은 회복이 아니라 JSON→시트 쓰기 검증으로 구분한다. TC 사이의 의존(예: 사전 조건의 'ID-1 계정')은 맥락 열 대상이 아니며 활용 방식은 미정.
- 2026-12-11: 복원용 History는 도구 관리 파일 `<dataDir>/history/<ID>.jsonl`(TC별 JSON Lines, 덧붙이기만)로 두고 Git에 커밋한다. 병합용 Base(`.sync/`, Git 제외)와 분리한다. 사용자 선택(REQ-0003).
- 2026-12-11: 실행 값 열은 설정 `executionColumns`로 지정하고 기본은 `["결과"]`다. 이 열만 바뀌면 TC Revision을 올리지 않으며 restore에서도 되돌리지 않는다. '환경'은 정의(축)로 남긴다. 사용자 선택(REQ-0003).
- 2026-12-11: Revision은 `sync --apply` 끝에 동기화된 상태를 History와 비교해 기록한다(정의 필드 해시가 다를 때만, 출처 기준·JSON·시트·양쪽, 양쪽에서 사라지면 삭제 표시). `restore`는 JSON만 바꾸고 시트는 다음 sync의 3-way 병합이 반영한다(시트 직접 쓰기 없음). TC JSON과 이력 줄에 `schemaVersion: 1`, 모르는 버전은 반영 차단. Product Version·Execution Record는 후속. 세부는 Claude 결정(REQ-0003).
- 2026-12-11: 후속 순서(사용자 지정): REQ-0003(검사 등록 + 변경 이력·복원) 다음에 웹 대시보드·로컬 API, 대량 삭제 안전장치를 진행한다. 이후 CED 참조 검증·역조회(기존 4) 등.
- 2026-12-11: 역할 구분(사용자 정의). Sheets는 동료(향후)에게 배포·공유하는 면, 로컬 웹 대시보드는 사용자 전용 작업대(TC 관리, JSON 편집, 적용 전 Preview). '전용'은 환경적 의미(127.0.0.1·로컬 키)이며 다른 사람을 제한하지 않는다. 동기화 엔진(양쪽 편집 + 3-way 병합)은 유지하고, 동료의 시트 수정은 Preview에 '들어온 변경'으로 보인 뒤 적용 시 반영한다. 사용자 선택(REQ-0004).
- 2026-12-11: 대시보드 1차 범위는 행 보기·JSON 편집·Preview(적용 후 시트 모습, 칸 단위 강조)·적용·이력/restore. 시트·탭 관리는 상태 보기만, source 추가·init 버튼은 다음 REQ. 외부 웹이 부르는 API는 보류(대시보드 자체 API만). Node 내장 http + 빌드 없는 HTML/JS(의존성 추가 없음), 127.0.0.1 전용·Host 검사·실행별 토큰으로 쓰기 보호, 시트 읽기는 버튼으로만. 범위는 사용자 선택, 기술 세부는 Claude 제안.
- 2026-12-11: 대량 삭제 안전장치는 개수 기준이다. 한 sync에서 시트 행 삭제로 지워질 JSON이 설정 `deleteGuard`(기본 5, 0이면 모든 삭제 확인)보다 많으면, 삭제 개수를 정확히 같은 값으로 확인받기 전까지 아무것도 쓰지 않는다(CLI `--allow-deletes N`, 대시보드 입력 칸). 사용자 선택(REQ-0005). 지운 TC는 이력에서 restore 가능.
- 2026-12-11: CED 참조 검증·역조회(REQ-0006). CED는 `cedDir`(기본 `<설정 폴더>/ced`)의 `<제품>/<키>.md` frontmatter(`appearsIn`·`status`)만 읽고 쓰지 않는다. 오류(종료 코드 2)는 없는 `ced` 키·맥락 형식 오류·대소문자만 다른 `db` 컬럼, 주의는 여러 제품에 있는 키(`제품/키`로 지정)·confirmed가 아닌 노트·CED에 없는 `db` 컬럼(CED는 확인된 노트만 담으므로 누락 후보). 역조회는 직접 참조와 노트↔컬럼 경유를 구분해 보여 준다. 대상은 로컬 JSON. 세부는 Claude 결정(사용자: 1·2·3 모두 진행).
- 2026-12-11: 대시보드 2차(REQ-0007). init은 미리 보기 후 적용하며, 적용 직전 다시 계획해 미리 본 내용과 다르면 쓰지 않는다. 탭 등록·해제는 설정 파일 `sources`만 고친다(다른 키 유지, parseConfig로 검증 후 원자적 쓰기). 해제는 key 일치 확인, 데이터 폴더 보존, 마지막 탭 불가. 단일 `sheet` 설정은 데이터 위치가 바뀌므로 대시보드에서 변환하지 않는다. 세부는 Claude 결정.
- 2026-12-11: 대량 필드 비우기 감지(REQ-0008). 한 sync에서 채워진 칸이 비워지는 수(시트 쪽 + JSON 쪽 합계)가 설정 `clearGuard`(기본 5, 0이면 모든 비우기 확인)보다 많으면 정확한 개수 확인(`--allow-clears N`, 대시보드 입력) 전까지 아무것도 쓰지 않는다. 실행 값 열(실행 주기마다 비우는 값)과 같은 TC에서 새 필드로 옮겨진 값(열 이름 변경)은 세지 않는다. deleteGuard와 같은 방식. 세부는 Claude 결정.
- 2026-12-11: 대시보드 화면 구성(REQ-0009, 사용자 요구). 왼쪽 사이드바(화면 전환·탭 목록, 맨 아래 UI 검사), 오른쪽 사이드바(TC 상세: JSON·펼친 보기·편집·이력), 하단 가운데 아이콘 전용 도구 위젯(처음 버튼은 이전·다음 탭 이동). 글꼴은 Pretendard를 저장소에 포함해 로컬로 서빙(사용자 선택: CDN·npm 대신, OFL 라이선스 동봉). 배치는 사용자, 세부 구현은 Claude.
- 2026-12-11: UI 검사기는 dev 모드(`pnpm dev` = `serve --dev`)에서만 서빙·로딩한다. 일반 `serve`는 `inspector.js`를 404로 거절한다. UI ID는 `data-ui-id`/`data-ui-instance`와 `inspector.js`의 `UI_NAMES` 표로 관리하며, 개별 UI는 이후 필요할 때마다 표와 마커를 함께 추가한다(사용자 지정). rusty-design의 DevInspector 방식을 바탕으로 하되, 고정 기능 없이 클릭하면 ID만 클립보드에 복사한다(사용자 지정). 미등록 하위 요소도 `<구역 ID>/<요소>` 파생 ID로 가리킨다. 검사 중에는 실제 실행을 막는다.
- 2026-12-11: 용어. 설정의 source(파일·시트 탭 한 쌍에 연결된 TC 묶음)를 화면·문서에서 **Suite**라 부른다(사용자 결정). 내용 개념(작업공간 > Suite > TestCase > 필드)과 보관 위치(Google Sheets 파일·시트 탭, 로컬 JSON)를 분리해 설명한다. 설정 키 `sources`·`data/sources/<key>/`는 기존 데이터 호환을 위해 유지. 시트의 실제 탭을 뜻할 때는 '시트 탭'. 구조 도움말은 좌측 사이드바 `?`(`help.js`, dev 모드와 무관하게 항상).
- 2026-12-11: 데이터 저장 방향(REQ-0009 논의, 사용자 수용). 원본은 JSON·Git 유지, SQLite(`node:sqlite`, 새 패키지 없음)는 JSON에서 재생성 가능한 조회 색인(`data/.index/`, Git 제외)으로 둔다. PostgreSQL·Prisma는 공유 서버가 필요해질 때 검토. 실행 기록처럼 새 원본 데이터는 SQLite에만 두지 않는다(제안). 구현은 새 REQ에서.
- 2026-12-11: 대시보드 2차 화면(REQ-0009, 사용자 요구·배치는 사용자, 세부는 Claude). 우측 사이드바는 TC 선택 시에만 슬라이드로 열림. 배치 해석: 좌측 사이드바는 창 아래까지, Footer는 가운데+우측 아래(우측 사이드바는 Footer 위에서 끝남), 도구 위젯은 Footer 바로 위. 상태 표시는 Footer로. 헤더 오른쪽 저장·불러오기·내보내기. 불러오기는 `POST /api/sources/:i/import` 미리 보기 → planId 일치 시에만 쓰기, 수정은 TC 전체 교체(필드 병합 아님), 로컬 JSON만. 내보내기의 '현재 시트에 반영'은 Preview로 연결(바로 쓰지 않음), ZIP은 브라우저에서 무압축 ZIP 생성(의존성 없음). 삭제는 우클릭 메뉴 → 확인 모달, JSON만 삭제. 모달 z-index 100, 우클릭 메뉴 90, UI 검사기 1000+(모달 위). '저장'(원래 Suite 기록)과 행 순서 이동(드래그 앤 드롭)은 SQLite·동기화 설계 논의 후.
- 2026-12-11: Suite 저장(스냅샷) 방향(사용자 선택, REQ-0009). 기록 대상은 로컬 JSON 기준(시트를 읽지 않음, Preview→적용 직후 저장하면 시트와 같음). Suite당 최대 10개, 넘으면 오래된 것부터 자동 삭제하되 '고정'한 것은 보존. 레드닷(좌측 하단 Footer 상태 앞, 헤더 저장 버튼에도 작은 점)은 마지막 스냅샷 이후 Suite 내용이 바뀌었을 때 켠다. 저장 형식 제안: 스냅샷 = ID→내용 해시 목록, 내용은 해시 이름 파일로 한 번만(중복 제거), Git 포함 원본, SQLite는 색인. 실측: TC JSON 평균 563바이트, 1000 TC 통째 10벌이어도 약 5.4MiB. 구현은 새 REQ로 분리.
- 2026-12-11: Suite 스냅샷 구현(REQ-0010, 세부는 Claude). `<dataDir>/snapshots/` = `index.json`(목록) + `<YYYYMMDD-HHMMSS>.json`(ID→`hashFields` 16자리) + `objects/<hash>.json`(빈 값 제외·키 정렬 fields), 스냅샷 삭제·자동 삭제 시 참조 없는 내용 파일 정리. 변경 판정은 기존 `hashFields`(빈 칸·키 순서 무시). 저장 기록이 없고 TC가 있으면 레드닷 켬('저장 기록 없음'). 되돌리기는 로컬 JSON만(저장 뒤 추가된 TC 삭제 포함), 미리 보기 planId(현재 JSON 내용 기준)가 같을 때만 적용. 읽지 못한 JSON이 있으면 저장·되돌리기 거절. SQLite 없이 파일만으로 동작(색인은 SQLite REQ에서).
- 2026-12-12: TestCase Health(REQ-0011). DEPRECATED처럼 사람만 아는 사실은 맥락 JSON 키에 둔다: `status`("active"|"deprecated", 이유는 `reason`), 새 시트 열·로컬 전용 파일은 쓰지 않음(사용자 선택). 세부(Claude): 상태는 진단으로만 산출, 우선순위 DEPRECATED > BROKEN(맥락 오류·ced-check 오류·모르는 @조각·시트 대조 보류) > CONFLICTED(시트를 읽었을 때만: CLI `health --sheet`, 대시보드는 그 Suite의 마지막 Preview) > STALE(관련 CED 노트 `updated`가 TC 마지막 Revision·`reviewedAt`보다 늦음) > UNVERIFIED(근거 없음·확인 안 된 노트·CED에 없는 컬럼·CED 노트 없음·비교 이력 없음) > VALID. STALE 해제용 맥락 `reviewedAt`(YYYY-MM-DD, 그날 끝까지). CLI는 BROKEN·CONFLICTED가 있으면 종료 코드 2. Coverage '적용 대상 아님'은 범위 밖.
- 2026-12-12: Coverage 칸 분류(REQ-0011 2단계). 칸 = 적용 대상(유효 TC 있음)·누락 후보(TC 없고 지정 없음, DEPRECATED TC만 있는 칸 포함·따로 표시)·적용 대상 아님(사람 지정). DEPRECATED TC는 세지 않는다. '적용 대상 아님'은 `<dataDir>/coverage.json`(`schemaVersion` 1, `notApplicable: [{axes, cell, reason}]`, Git 포함, 시트 동기화 안 함)에 두고, 축 순서는 무관하며 같은 칸은 하나만(사용자 선택: 위치·CLI와 대시보드 모두). TC가 있는 칸의 지정, 쓰이지 않는 값의 지정은 주의로만 알리고 지우지 않는다. CLI `coverage`는 모든 source 합산(`--source`), 대시보드 Coverage는 현재 Suite. 세부는 Claude.
- 2026-12-12: JS/TS SAST 발견(하네스 REQ-0013 이후)은 예외·disable 없이 코드로 해결한다. 대시보드 API 토큰은 `timingSafeEqual`로 비교한다.
- 2026-12-13: Health는 왼쪽 '화면'의 Health 화면에서 확인한다(행 표의 Health 열·필터 제거, 상세 사유 유지, 사용자 기획 조정). app.header 아래·왼쪽 사이드바 오른쪽에 화면 헤더(`view.header`)를 두고 화면별 조작을 놓는다(사용자 배치). 열 숨김은 Suite별·대시보드 표시만(사용자 선택): JSON·시트·동기화·검색·상세는 그대로, `<Suite dataDir>/view.json`(`schemaVersion` 1, `hiddenColumns`, Git 포함), ID 열 불가, 값 있는 TC가 있으면 "Row에 값이 있는 상황입니다. 숨기겠습니까?" 확인(사용자 문구). 시트 현재 상태 읽기 버튼은 보류(사용자). 세부는 Claude(REQ-0012).
- 2026-12-13: 회복(깨지거나 오래된 TC를 현재 승인된 근거에 맞게 다시 유효하게 함, 과거 복원과 구분)은 REQ-0013(규칙 근거·TC 연결·영향 식별)과 REQ-0014(수정안·검토·적용)로 나눈다. 근거는 규칙 단위(규칙 ID별 버전), 규칙은 TC 시트와 별도의 시트 탭에 두고 기존 동기화·이력으로 관리(규칙 Revision = 버전), TC 연결은 맥락 `requirements`(TC 시트에 규칙 ID 열 없음). 규칙 변경은 해시 감지 + 사람의 의미/표현 분류, 의미 변경만 영향. 검토 기록으로 TC Revision이 올라도 되며 검토자는 Git 이름. LLM 호출 기능은 보류하고 REQ-0015에서 논의. 사용자 결정(규칙 탭 위치는 Claude 권장). 근거: `docs/plan/2026-12-13-product-direction-analysis.md`(Codex 분석) 평가.
- 2026-12-13: 규칙 탭 구현(REQ-0013, 세부는 Claude). 설정 `rules: {sheet, idColumn?, columns?, contentColumns?, spreadsheetId?}`(기본 열 `규칙 ID | 기능 | 규칙 내용 | 출처 | 상태`, 내용 열 `규칙 내용`), TC 탭·조각 탭과 같은 탭은 거절. 로컬 `<dataDir>/rules/`(tcs·history·`classifications.json`, Git 포함)에 기존 동기화·병합·가드·이력을 그대로 쓴다(`rulesTarget`: 규칙 ID 열, 맥락·실행 값·축 없음). 규칙 버전 = 규칙 행 Revision. 내용 열이 아닌 열(출처·상태)만 바뀌면 버전은 오르지만 분류할 변경이 아니다. `sync`는 source를 고르지 않으면 규칙 탭도 함께 다루고, init도 규칙 탭을 준비한다.
- 2026-12-13: 규칙 변경 분류(REQ-0013). 내용 열 해시가 이전 Revision과 다르면 내용 변경, 분류는 `classifications.json`의 `{rule, rev, hash, kind: meaning|wording, by, at}`(같은 변경의 재분류는 교체, 내용 해시가 다르면 무시하고 주의). 규칙 삭제는 분류 없이 의미 변경. 분류 전 변경에 걸린 TC는 영향을 단정하지 않고 "분류 대기"(Health UNVERIFIED).
- 2026-12-13: TC 연결(REQ-0013). 맥락 `requirements: [{id, rev, by?, at?}]`(rev = 사람이 확인한 규칙 버전, 같은 규칙 두 번 금지). 연결(`link`)은 현재 버전으로 검토 표시를 겸한다. "변경 없음 확인"(`review`)은 검토 버전을 현재 버전으로 올리며 맥락 칸 변경이라 다음 sync에서 TC Revision이 오른다. 검토자는 Git `user.name`(CLI `--by`로 바꿈). 영향 상태: 연결 오류(형식·없는 규칙·현재보다 큰 버전) > 다시 볼 TC(검토 이후 의미 변경·삭제) > 분류 대기 > 연결 없음 > 최신, DEPRECATED는 제외. Health는 연결된 규칙에 대해 검토 버전 기준으로 STALE을 판정하고(다른 필드 수정으로 풀리지 않음), 없는 규칙은 BROKEN, 근거 판정에 requirements를 포함한다. CED 기반 STALE은 그대로.
- 2026-12-13: 연결 후보(REQ-0013). LLM 없이 키워드 일치: 한글은 2글자 조각, 숫자는 바로 뒤 한글 한 글자까지("5회"), 영문 단어. 점수 = 규칙 용어 중 TC에 있는 비율(규칙 사이 IDF 가중), 기본 0.3 이상 TC당 3개. 대상 TC 텍스트는 ID·맥락·실행 값 열 제외, 규칙 텍스트는 규칙 ID 제외 전부. 사람이 승인해야 연결된다.
- 2026-12-13: 합성 표본·기준선(REQ-0013). `examples/lockout/`(가상 로그인 잠금 정책 규칙 5개 v1→v2, TC 21개, 정답표 `answers.json`: 규칙 변경 분류·영향 TC·기대 변경·참 연결)와 `setup.ts`, CLI `rules-eval`. 기준선: 재현율 50%(5/10), 정밀도 63%(5/8), 연결 빠진·틀린 영향 TC 5개 중 키워드 후보 적중 3. 같은 작성자가 만든 자기 채점이라 실제 성능이 아니다. 정답표는 REQ-0014·0015 평가에도 쓴다.
- 2026-12-13: 대시보드 규칙 영향 화면(REQ-0013). 분류 버튼, Suite TC 영향 표(변경 없음 확인·후보 연결·연결 해제), 규칙 목록, 규칙 탭 Preview·적용(대량 삭제·비우기 확인이 필요하면 CLI로). API: `GET /api/sources/:i/impact`, `POST /api/rules/classify|preview|apply`, `POST /api/sources/:i/tcs/:id/review|link`. 모두 로컬 JSON·분류 파일만 쓰고 시트는 기존 Preview→적용.
- 2026-12-13: 수정안 형식·저장(REQ-0014, 세부는 Claude). Suite별 `<dataDir>/proposals/<P-YYYYMMDD-HHMMSS-xxxx>.json`(수정안당 파일 하나, Git 포함, `schemaVersion` 1). 작성자는 초안(`tc`·`kind`·`author`·`changes[{field, after, reason}]`·`rules`·`kept`·`changed`·`undecidedReason`)만 쓰고 `propose`가 기준(`base: {rev, hash}` = TC 마지막 Revision·내용 해시)·`before`·규칙 버전(`rules[{id, from, to}]`)을 채운다. 종류 modify·add·deprecate·no-change·undecided, 작성자 human·claude·codex. 이유는 필드마다 필수. ID·맥락·실행 값 열은 수정안으로 바꾸지 않는다(맥락은 도구가 관리). 규칙을 생략하면 TC 연결 중 검토 버전이 뒤처진 것.
- 2026-12-13: 수정안 검토·적용(REQ-0014). 승인 = 통째 적용(승인과 로컬 JSON 쓰기를 한 동작으로, 시트는 기존 Preview → 적용). 승인 전 After 수정은 그 수정안이 바꾸는 필드만, 원래 제안은 `review.edited`에 남김. 적용 시 `requirements`를 `to` 버전·검토자(Git `user.name`)·날짜로 갱신, 폐기는 맥락 `status: "deprecated"`·`reason`(= changed), 추가는 새 TC JSON. 거부 조건: TC 내용 해시·마지막 Revision이 base와 다름, 규칙 현재 버전이 `to`와 다름·삭제됨, 추가 ID가 이미 있음, 판단 보류, 이미 처리됨. 거부되면 아무것도 쓰지 않고 수정안은 열린 채 남는다(자동 갱신 없음, 최신 TC로 다시 초안). 대시보드 "수정안" 화면과 API `GET /api/sources/:i/proposals`, `POST …/proposals/:id/approve|reject`.
