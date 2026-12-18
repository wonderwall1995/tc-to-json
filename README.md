# tc-to-json

QA TestCase를 Google Sheets 행 단위로 JSON에 옮기고, 사람이 시트와 JSON 어느 쪽을 고쳐도 양쪽을 맞춘다.

- 쓰기는 평면: 시트 1행 = `data/tcs/<ID>.json` 1개. 필드 키는 시트 헤더 이름 그대로다(컬럼 구성은 아직 미정이라 고정하지 않음).
- 읽기는 입체: 축 열(기능·조건·환경·관련 DB 컬럼 등)로 교차해 빈 칸(누락 후보)을 본다.
- 반복 단계는 조각 탭에 두고 셀에서 `@id`로 참조한다(1단계만).

## 실행

Node 22.18 이상(TypeScript를 빌드 없이 직접 실행).

```powershell
pnpm install
node src/cli.ts init                          # 탭·헤더 준비 미리 보기(--apply로 반영)
node src/cli.ts sync --config <설정>           # 미리 보기
node src/cli.ts sync --apply --config <설정>   # 반영
node src/cli.ts coverage 대분류 환경 --config <설정>   # 축 교차: 적용 대상·누락 후보·적용 대상 아님
node src/cli.ts not-applicable 대분류 환경 결제 localbackend --reason "PG 샌드박스 없음" --config <설정>  # 칸 지정(--remove로 해제)
node src/cli.ts health --config <설정>                # TC 품질 상태(--sheet로 충돌까지)
node src/cli.ts show TC-001 --config <설정>
node src/cli.ts history TC-001 --config <설정>        # 변경 이력
node src/cli.ts restore TC-001 --rev 1 --config <설정> # 복원 미리 보기(--apply로 JSON 반영)
node src/cli.ts ced-check --config <설정>             # 맥락 참조를 ced/ 노트와 대조
node src/cli.ts refs users.balance --config <설정>    # 역조회: 이 컬럼·테이블·노트에 걸린 TC
pnpm test; pnpm typecheck
```

Google 없이 해 보기: `examples/config.file.json`은 `examples/sample-sheet.json`을 시트 대신 쓴다. 이 파일들은 반영 시 바뀌므로 복사본으로 실행한다.

## 로컬 대시보드 (작업대)

Sheets는 동료와 나누는 배포 면이고, TC 관리·JSON 편집·적용 전 확인은 이 대시보드에서 한다.

```powershell
pnpm dev --config <설정>                        # = node src/cli.ts serve --dev, 기본 포트 4317 (`--` 없이)
node src/cli.ts serve --port 4400 --config <설정>   # UI 검사기 없이
```

용어: **Suite**는 함께 관리하는 TestCase 묶음이고, 설정의 `sources` 한 줄 = Google Sheets 파일의 시트 탭 한 장과 연결된다(설정 키·`data/sources/<key>/` 폴더 이름은 호환을 위해 그대로). TestCase = 시트 1행 = JSON 1개, 필드 = 열. 왼쪽 사이드바 아래 `?`에 QA 용어(ISTQB 기준)로 정리한 구조 도움말이 있다.

화면 구성: 헤더 오른쪽에 저장(Suite 기록, 준비 중)·불러오기·내보내기. 왼쪽 사이드바(화면 전환·Suite 목록, 아래쪽 `?` 도움말, dev 모드면 맨 아래 UI 검사)는 창 아래까지 이어진다. 가운데 본문 아래에 Footer(왼쪽 상태 메시지, 오른쪽 현재 Suite·시트 탭·TC 수·마지막 적용)가 깔리고, 하단 가운데 도구 위젯(아이콘 버튼: `‹` `›` 이전·다음 Suite)이 Footer 바로 위에 뜬다. 오른쪽 사이드바(고른 TC의 JSON·펼친 보기·편집·이력)는 행을 고를 때만 밀려 나오고 `×`·Esc로 접히며, 접혀 있으면 표가 그만큼 넓어진다.

- **행 추가**: 하단 위젯의 `< R+ >`에서 R+를 누르면 TC ID 외 값이 비어 있는 행 하나를 추가한다. 여러 행 추가와 수량 입력은 제공하지 않는다. 수동 행 삭제 UI/API는 현재 제공하지 않는다. 시트 반영은 Preview → 적용을 사용한다.
- **불러오기**: JSON 파일을 하나 또는 여러 개 고른다. 파일마다 TC 하나(`{schemaVersion?, id, fields}`) 또는 그 배열. 확인 모달에 파일별 추가·수정(바뀌는 필드)·같음·건너뜀(이유)이 나오고, 확인하면 현재 Suite의 로컬 JSON에 쓴다. 수정은 파일 내용으로 TC 전체를 바꾼다. 미리 본 뒤 JSON이 바뀌었으면 쓰지 않는다.
- **저장(스냅샷)**: 헤더 "저장"(Ctrl+S)으로 현재 Suite의 로컬 JSON 상태를 이름(선택)과 함께 기록한다. 시트는 읽지 않으므로 Preview → 적용 직후에 저장하면 시트와 같은 상태다. Suite마다 최대 10개, 넘으면 고정(📌)하지 않은 가장 오래된 것부터 지운다(모두 고정이면 저장 거절). 마지막 저장 이후 TC가 추가·삭제·수정되면 왼쪽 아래 Footer와 저장 버튼에 빨간 점이 켜진다(빈 칸·키 순서 차이는 변경 아님). 저장 목록에서 비교(저장 당시 → 지금, 필드별), 되돌리기(로컬 JSON을 그 상태로: 다시 생김·되돌림·지움을 미리 본 뒤 적용, 시트는 다음 Preview → 적용), 고정, 삭제. 위치: `<dataDir>/snapshots/`(`index.json`, `<id>.json` = ID→내용 해시, `objects/<해시>.json` = 내용, 같은 내용은 한 번만), Git에 커밋하는 원본.
- **내보내기**: 모달에서 "현재 시트에 반영"(Preview를 만들어 보여 주고, 시트 쓰기는 Preview의 '적용'에서) 또는 "ZIP 파일로 JSON 다운로드"(현재 Suite의 TC를 저장 형식 그대로 `<suite>/<ID>.json`으로 묶음, 불러오기로 되가져올 수 있음). 글꼴은 저장소에 포함한 Pretendard(`src/web/static/fonts/`, SIL OFL 1.1, 라이선스 동봉)이며 외부 요청이 없다.

- **화면 헤더**: 헤더 아래, 왼쪽 사이드바 오른쪽에 현재 화면 이름·Suite와 그 화면의 조작을 둔다. 행 화면에서는 "열 표시"로 이 Suite의 표에서 열을 숨기거나 다시 보인다. 값이 있는 TC가 있는 열은 "Row에 값이 있는 상황입니다. 숨기겠습니까?" 확인을 거친다. 숨김은 대시보드 표시만 바꾸며 JSON·시트·동기화·검색·상세(JSON·편집)는 그대로다. ID 열은 숨길 수 없다. 설정은 Suite별 `<dataDir>/view.json`(`{"schemaVersion": 1, "hiddenColumns": [...]}`, Git 포함)에 남는다. 파일이 깨졌으면 모든 열을 보이고 주의로 알린다.
- **행**: 탭의 TC를 표로 본다(Preview 후에는 시트 열 순서). 행을 고르면 오른쪽 사이드바에 JSON(저장 형식), 펼친 보기(조각·맥락), 편집(열별 양식 또는 JSON 원문), 이력(Revision·복원)을 본다. 저장·새 TC·삭제는 로컬 JSON만 바꾼다. Rev 열은 TC의 마지막 Revision(정의가 바뀐 적용마다 r1, r2…), `-`는 아직 이력 없음.
- **Health**: TC 품질 상태를 모아 본다. 상태별 개수(눌러서 거르기)·상태 필터·TC별 진단 사유. 행을 누르면 오른쪽 상세가 열린다(상세 위쪽에도 사유).
- **Preview**: "시트 읽고 Preview"를 누를 때만 시트를 읽는다. 적용 후 시트 모습을 그리고, 시트에 쓰게 될 칸을 칠한다(마우스를 올리면 지금 값). 들어온 변경(시트→JSON), 충돌, 보류, 주의를 함께 보여 준다. "적용"은 `sync --apply`와 같다.
- **Suite·시트**: 등록된 Suite(source), TC 수, 마지막 적용 시각, Preview로 읽은 헤더 상태.
  - **탭·헤더 준비**: "시트 읽고 미리 보기" → "시트에 반영". CLI `init --apply`와 같다(모든 source + 조각 탭). 미리 본 뒤 시트의 탭·헤더가 바뀌었으면 쓰지 않고 다시 미리 보게 한다.
  - **Suite 등록·해제**: 설정 파일의 `sources`에 한 줄을 더하거나 뺀다(`serve --config`로 시작했을 때만, 설정이 `sources` 형식일 때만). 해제는 설정에서만 빼며 시트와 `data/sources/<key>/`의 JSON·이력은 지우지 않는다. 마지막 탭은 해제할 수 없다. 단일 `sheet` 설정은 데이터 위치가 바뀌므로 직접 옮긴다(아래 "여러 시트").
- Preview 이후 JSON 파일이나 동기화 기준이 바뀌면(대시보드나 다른 편집기, CLI) 그 Preview는 적용되지 않는다. 다시 Preview한다. CLI `sync --apply`에도 같은 검사가 걸린다.
- **UI 검사(dev 전용)**: `pnpm dev`(`serve --dev`)일 때만 서버가 `inspector.js`를 내주고 왼쪽 사이드바 맨 아래에 "UI 검사" 버튼이 생긴다. 켜면(Ctrl+Alt+I) 가리킨 UI가 강조되고 이름·ID가 보이며, 클릭하면 ID가 클립보드에 복사된다(반복 항목은 `ID @TC-ID`처럼 instance 포함). 켜 있는 동안 대시보드의 클릭·입력·키는 실행되지 않고 도움말도 열리지 않는다. Esc로 끈다. 등록 ID는 `data-ui-id`(반복 항목은 `data-ui-instance`)와 `src/web/static/inspector.js`의 `UI_NAMES` 표로 관리한다(지금: 화면 구역, 화면 전환 버튼, Suite 항목, 행 화면·Preview 컨트롤, 상세 탭, 도움말, 도구 버튼). 표에 없는 버튼·입력칸·표 머리글·칸·목록 항목 등도 보라색 점선으로 잡히며 ID는 `<구역 ID>/<요소>`(예: `rows.table/td[중분류] @signup-001`)로 만들어진다. 고정 ID가 필요해지면 표와 마커를 함께 추가한다.
- **도구 위젯에 버튼 추가**: `app.js`의 `TOOLS`에 `{ id, label, icon, run, enabled? }`를 더하고 아이콘 경로는 `ICONS`에 둔다. 버튼에는 `data-ui-id="tools.<id>"`가 자동으로 붙으므로 `UI_NAMES`에도 추가한다.
- 127.0.0.1에서만 열린다. API는 실행할 때마다 새로 만드는 토큰과 로컬 Host만 받으므로 다른 웹 페이지가 대신 호출할 수 없다. 같은 폴더에서 CLI sync와 동시에 쓰지 않는다.
- `TC 관리`: 기본 720×560의 고정 모달에서 현재 행 번호·TC ID 목록을 내부 스크롤로 확인한다. 추가는 R+ 한 행으로만 제공하며 수량 입력과 여러 행 추가 API는 폐기했다. TC ID는 기존 저장·동기화 식별 기준으로 유지하고 자동 생성한다. 빈 행은 ID 외 값이 없어도 저장하며, 저장·불러오기 때 앞뒤·중간 위치와 무관하게 자동 삭제하지 않는다. 새 행의 끝 위치는 Suite view.json의 rowOrder로 유지한다. 삭제·드래그 다중 선택 및 앞선 추가 기능 제안은 보류다.
- `열/행 표시`: Suite의 `view.json`에 숨긴 열 이름과 TC ID를 저장한다. 표시만 바뀌고 원본 데이터는 유지된다. 숨긴 행·열은 이 메뉴에서 다시 표시할 수 있다.
- 열/행 표시 창은 기본 960×640 크기로 고정하고 작은 화면에서만 화면 안으로 줄인다. Column은 체크박스로 표시·숨김을 선택하고, Row는 N~N 범위를 등록·해제한다. 번호 목록은 최대 264px 높이에서 내부 스크롤하며 펼침·등록으로 바깥 창 크기는 바뀌지 않는다. `hiddenRanges`는 등록 당시 TC ID를 고정하므로 번호가 바뀌어도 숨김 대상은 유지된다. 겹친 행 범위는 모두 해제해야 다시 보이며, 과거 개별 숨김도 별도로 해제할 수 있다. 과거 열 범위로 숨긴 열도 체크박스로 다시 표시할 수 있다.
- 상단 중앙은 Suite 이름과 마지막 저장 이름·스냅샷 파일명을 표시한다. TC 파일명/개수·세션 가져오기/복원·저장 안 된 변경 문구는 표시하지 않는다. 저장 버튼의 변경 점과 기존 파일 목록 툴팁은 유지한다.
- Google의 전체 시트 보호(경고 전용 포함)는 하단 시트 바에서 주황색으로 표시하고 시트 쓰기를 차단한다. 보호 상태 조회 실패도 수정 차단이다. 앱을 통한 로컬 JSON 변경·저장은 요청마다 경고 후 이번 작업만 허용하며 다음 저장은 다시 묻는다. ZIP 내보내기는 유지한다. 보호 정보는 화면 로딩과 변경 요청 때 조회하며, 표시 설정 변경은 TC 원본 변경이 아니므로 이 경고 대상이 아니다. 부분 셀 범위 보호를 전체 시트 보호로 표시하지는 않는다. 외부 에디터의 JSON 직접 수정을 막는 파일 권한 기능은 아니다.
- 컬럼 클릭은 공통 설정 JSON의 인증정보 없는 부분을 우측에 표시한다. 더블 클릭 또는 우클릭의 이름 변경으로 입력 후 확인하면 모든 Suite의 로컬 TC 필드·공통 설정·숨김 열 이름이 바뀐다. ID 값은 유지된다. 실제 Sheets 헤더는 자동 변경하지 않으므로 별도로 맞추고 Preview에서 확인한다. 과거 이력·스냅샷은 당시 상태로 보존한다.
- 셀 더블 클릭 또는 우클릭의 편집: Enter 반영, Shift+Enter 줄바꿈, Tab/Shift+Tab 반영 후 다음/이전 셀, Esc/바깥 클릭 취소. 셀 선택은 좌측 상단의 작은 삼각형으로 표시한다. 사이드바를 접어도 UI 검사 위젯은 계속 보인다(dev 모드).

## 여러 시트 (sources = Suite)

탭 하나면 설정에 `"sheet": "TC"`만 둔다(JSON은 `data/tcs/`). 여러 탭·여러 스프레드시트 파일은 `sheet` 대신 `sources`에 등록한다.

```json
"sources": [
  { "key": "login", "sheet": "로그인" },
  { "key": "pay",   "sheet": "TC", "spreadsheetId": "<다른 파일 ID>" }
]
```

- `spreadsheetId`를 생략하면 `provider.spreadsheetId`(기본 파일)를 쓴다. 다른 파일도 서비스 계정 이메일에 편집자로 공유해야 한다.
- source마다 JSON·base가 따로다: `data/sources/<key>/tcs/`, `data/sources/<key>/.sync/base.json`. 한 source의 충돌·차단은 다른 source 반영을 막지 않는다.
- 열 구성(`columns`·`axes`·`contextColumn`)과 조각 탭(기본 파일의 `fragmentSheet`)은 모든 source가 함께 쓴다.
- `sync`·`init`은 모든 source를 돈다. `--source <key>`로 하나만 고른다. `set-header`·`rename-column`은 source가 여럿이면 `--source`가 필수다.
- ID는 source 사이에서 겹치지 않게 쓰는 것을 권장한다. 겹치면 sync가 경고하고, `show`는 모두 보여 주며 `<key>/<ID>`로 하나를 고를 수 있다. `coverage`는 모든 source를 합쳐 본다(`--source`로 좁힘).
- `sheet` 설정에서 `sources`로 옮기면 JSON 위치가 바뀐다. 옮긴 뒤 첫 sync는 시트에서 JSON을 새로 받는다(옛 `data/tcs/`는 남으니 확인 후 지운다). 옮기기 전에 sync로 양쪽을 맞춰 두면 잃는 편집이 없다.

## 시트 준비 (init)

- 설정의 `columns`(없으면 기본 템플릿)와 `fragmentSheet`를 기준으로: 없는 탭은 만들고, 빈 헤더 행은 채우고, 헤더가 있으면 빠진 열만 끝에 추가한다.
- 기존 열의 이름 변경·순서 변경·삭제와 데이터 행 수정은 하지 않는다. 헤더가 비었는데 아래에 데이터가 있으면 손대지 않고 보고한다.

## 맥락 열

설정 `contextColumn`(예: `맥락`) 칸에는 JSON 객체를 넣는다. 빈 칸은 맥락 없음.

```json
{"db": ["users.balance"], "ced": ["balance"], "memo": "잔액 합산 기준"}
```

- `db`: `테이블.컬럼` 목록(CED 노트의 `appearsIn`과 연결), `ced`: CED 키 노트 이름. 그 밖의 키는 자유.
- `status`: `"active"` 또는 `"deprecated"`(검증 대상이 폐기된 TC, 이유는 `reason`에 자유롭게). `reviewedAt`: `"YYYY-MM-DD"`, CED가 바뀐 뒤 TC를 검토했지만 고칠 것이 없었을 때 적는다. 둘 다 아래 Health 진단에 쓰인다.
- `requirements`: `[{"id": "LOCK-01", "rev": 2, "by": "이름", "at": "YYYY-MM-DD"}]` 이 TC가 따르는 규칙(규칙 탭)과 사람이 확인한 규칙 버전. 보통 `link`·`review` 명령이나 대시보드가 적는다. 아래 "규칙과 영향".
- 형식이 틀리면 sync가 "주의 맥락 …"으로 알려 주지만 동기화는 막지 않는다. `show <ID>`는 맥락을 보기 좋게 펼친다.
- 열 이름 변경: `node src/cli.ts rename-column <옛> <새> [--apply]`. 데이터는 제자리, 다음 sync에서 JSON 키도 바뀐다. 설정의 columns·axes·contextColumn은 직접 맞춘다.

## 동기화 규칙

마지막 동기화 상태(`data/.sync/base.json`)를 기준으로 필드 단위 3-way 병합한다.

| 상황 | 결과 |
| --- | --- |
| 한쪽만 바뀜 | 바뀐 값이 다른 쪽으로 간다 |
| 양쪽이 같은 값으로 바뀜 | 그대로 수렴 |
| 같은 필드를 양쪽이 다르게 바꿈 | 충돌. 그 TC는 양쪽 모두 손대지 않는다 |
| JSON에서 새 ID | 시트 끝에 행 추가 |
| 시트에서 새 ID | JSON 파일 생성 |
| 시트에서 행 삭제, JSON 변화 없음 | JSON 삭제 |
| JSON 삭제, 시트 변화 없음 | 시트 행은 지우지 않고 "사람이 직접 삭제"로 보고 |
| JSON에 시트에 없는 열 | 보류(시트에 열을 먼저 추가) |
| JSON 파일을 읽을 수 없음 | 전체 반영 차단(삭제로 오인 방지) |
| 시트에서 행이 한꺼번에 사라져 JSON 삭제가 `deleteGuard`(기본 5)보다 많음 | 확인 전까지 반영 안 함. CLI `--allow-deletes <삭제 개수>`, 대시보드는 개수 입력. 개수가 정확히 같아야 함 |
| 채워진 칸이 한꺼번에 비워짐(시트 또는 JSON 쪽, 합계가 `clearGuard` 기본 5보다 많음) | 확인 전까지 반영 안 함. CLI `--allow-clears <비우기 개수>`, 대시보드는 개수 입력. 실행 값 열(`executionColumns`)과 열 이름 변경으로 옮겨진 값은 세지 않음 |

- 충돌 해결: 시트나 JSON 한쪽 값을 다른 쪽과 같게 고친 뒤 다시 sync.
- 시트에는 바뀐 셀만 RAW 텍스트로 쓴다. 반영 직전 시트를 다시 읽어, 계획 이후 대상 행이 바뀌었으면 아무것도 쓰지 않고 중단한다.
- 시트에서 ID가 비었거나 중복된 행은 동기화하지 않고 보고한다.

## 변경 이력·복원

병합용 Base(`data/.sync/base.json`, 기기별·Git 제외)와 별도로, 복원용 History를 `data/history/<ID>.jsonl`(source가 여럿이면 `data/sources/<key>/history/`)에 남긴다. Git에 커밋해 함께 관리한다.

- TC Revision은 **정의** 필드가 바뀔 때만 오른다. 실행 값 열(설정 `executionColumns`, 기본 `["결과"]`)만 바뀐 경우는 오르지 않는다.
- 기록 시점: `sync --apply`가 끝날 때 동기화된 상태를 History와 비교해 바뀐 TC마다 Revision 1개(어느 쪽이 바꿨는지: 기준·JSON·시트·양쪽). 양쪽에서 사라진 TC는 삭제 표시. 기록이 중간에 끊겨도 다음 sync에서 따라잡는다. 첫 sync는 모든 TC를 기준(r1)으로 기록한다.
- `node src/cli.ts history <ID>`: Revision 목록과 바뀐 필드. `--rev N`으로 그 시점 내용.
- `node src/cli.ts restore <ID> --rev N [--apply]`: JSON의 정의 필드를 Revision N으로 되돌린다(Before/After 표시, 실행 값 열은 지금 값 유지). 시트는 건드리지 않는다. 다음 `sync --apply`가 JSON 쪽 변경으로 시트에 반영하며, 그사이 시트도 같은 필드가 바뀌었으면 충돌로 보고한다. 삭제된 TC도 그 전 Revision으로 되살릴 수 있다(시트에 행 추가).
- TC JSON 파일에는 `schemaVersion`(현재 1)이 들어간다. 이 값이 없는 이전 파일은 그대로 읽고, 모르는 버전은 읽기 실패로 보고 반영을 막는다.
- Product Version(제품 버전)과 실행 기록(Execution Record)은 아직 다루지 않는다.

## Google Sheets 연결 (서비스 계정)

1. Google Cloud 콘솔에서 프로젝트 생성, Google Sheets API 사용 설정(결제 계정 불필요).
2. 서비스 계정 생성 → 키(JSON) 발급. 저장소 밖에 보관한다. 커밋 금지.
3. 대상 스프레드시트를 서비스 계정 이메일(`...@...iam.gserviceaccount.com`)에 편집자로 공유.
4. `examples/config.sheets.json`을 복사해 `tc-to-json.config.json`으로 두고 `spreadsheetId` 입력(이 파일은 Git 제외).
5. 키 파일 경로를 설정 `provider.keyFile`에 슬래시(`C:/...`)로 적거나, 환경 변수 `TC2J_GOOGLE_KEY`(이름은 `credentialsEnv`로 변경 가능)에 지정한다. `projects/tc-to-json` 폴더에서 `node src/cli.ts sync`를 실행한다.

## CED

`ced/<제품>/`에 dbviewer-tagger가 만든 CED(`.ced-manifest.json` + 키별 Markdown)를 복사해 둔다(다른 위치는 설정 `cedDir`). 이 도구는 CED를 읽기만 한다. 노트는 frontmatter의 `appearsIn`(`테이블.컬럼` 목록)·`status`를 쓰고, 목차(`<제품>.md`)는 건너뛴다.

- `ced-check`: 모든 source의 로컬 JSON 맥락을 대조한다. 출력은 `오류`와 `주의`로 나뉜다. 오류가 있으면 종료 코드 2.

  | 분류 | 뜻 |
  | --- | --- |
  | 오류 깨진 참조 | `ced` 키에 해당하는 노트 없음 |
  | 오류 맥락 오류 | 맥락 칸이 JSON 객체가 아니거나 형식이 틀림 |
  | 오류 대소문자 | `db` 값이 CED 컬럼과 대소문자만 다름 |
  | 주의 모호 | 키가 여러 제품에 있음(`제품/키`로 지정) |
  | 주의 확인 안 된 노트 | 노트 `status`가 `confirmed`가 아님(예: suspended) |
  | 주의 CED에 없는 컬럼 | `db` 컬럼이 어느 노트의 `appearsIn`에도 없음. CED는 확인된 노트만 담으므로 오류가 아니라 누락 후보 |

- `refs <질의>`: 역조회. `테이블.컬럼`이면 그 컬럼을 `db`에 둔 TC와 그 컬럼이 든 노트를 `ced`에 둔 TC, `테이블`이면 그 테이블의 컬럼을 `db`에 둔 TC, 노트 키(`키` 또는 `제품/키`)면 그 노트를 `ced`에 둔 TC와 노트의 `appearsIn` 컬럼을 `db`에 둔 TC를 보여 준다. 각 줄에 어떤 경로로 걸렸는지 표시한다.
- 읽는 대상은 로컬 JSON이다. 시트의 최신 내용을 보려면 먼저 sync한다.

## TestCase Health

TC 자체의 품질 상태다. 제품 테스트 결과(Pass/Fail, `결과` 열)와는 별개이며, 사람이 따로 관리하는 열을 늘리지 않고 이미 있는 맥락·CED·조각·이력·시트 대조에서 진단한다.

- CLI: `node src/cli.ts health [--sheet] [--all]`. 상태별 개수와 VALID가 아닌 TC의 사유를 보여 준다. `--sheet`는 시트를 읽어(쓰지 않음) 충돌까지 판정, `--all`은 VALID도 나열. BROKEN·CONFLICTED가 있으면 종료 코드 2.
- 대시보드: 왼쪽 '화면'의 Health 화면(상태별 개수·필터·사유 목록), TC 상세 위쪽에 사유. 행 표에는 Health 열을 두지 않는다. CONFLICTED는 그 Suite를 Preview(시트 읽기)한 뒤 마지막 Preview 기준으로 보인다.

한 TC에 여러 사유가 있으면 아래 순서에서 앞선 상태를 대표로 보인다.

| 상태 | 판정 |
| --- | --- |
| DEPRECATED | 맥락 `status: "deprecated"` |
| BROKEN | 맥락 형식 오류, 깨진 CED 참조·대소문자 불일치(`ced-check` 오류), 정의되지 않은 `@조각`, 시트 대조에서 보류된 행, 없는 규칙·현재보다 큰 검토 버전 |
| CONFLICTED | 시트를 읽었을 때 같은 칸을 양쪽에서 다르게 고친 충돌 |
| STALE | 연결된 규칙이 검토 버전 이후 의미 변경·삭제됨, 또는 참조한 CED 노트(`ced` 직접 또는 `db` 컬럼이 든 노트)의 `updated`가 TC의 마지막 Revision과 `reviewedAt`보다 늦음 |
| UNVERIFIED | 입력한 참조의 확인 안 된·모호한 노트, CED에 없는 컬럼, 연결된 규칙의 분류 대기·규칙 탭 미설정, 비교할 이력·`reviewedAt` 없음. CED·맥락·근거 자체를 등록하지 않은 것은 해당하지 않음 |
| VALID | 위 사유가 없음 |

CED 기반 STALE은 TC를 고쳐 sync하면(새 Revision) 또는 맥락에 `reviewedAt`을 적으면 풀린다. 규칙 기반 STALE은 TC의 다른 필드를 고쳐도 풀리지 않고, 검토 버전을 올려야(`review`) 풀린다.

## Coverage

두 축(설정 `axes`)을 교차해 칸마다 TC를 센다. 빈 칸은 확정된 결손이 아니다.

| 칸 | 뜻 |
| --- | --- |
| 적용 대상 | 유효한 TC가 하나 이상 있음 |
| 누락 후보 | TC가 없고 '적용 대상 아님' 지정도 없음. DEPRECATED TC만 있는 칸도 여기(따로 표시) |
| 적용 대상 아님 | 사람이 "이 교차는 테스트 대상이 아님"으로 지정한 빈 칸 |

- DEPRECATED TC(맥락 `status: "deprecated"`)는 세지 않는다.
- '적용 대상 아님'은 `<dataDir>/coverage.json`(`{"schemaVersion": 1, "notApplicable": [{"axes": [축A, 축B], "cell": [값A, 값B], "reason": "…"}]}`, Git 포함, 시트와 동기화하지 않음)에 둔다. 축 순서는 상관없다. 지정은 CLI `not-applicable` 또는 대시보드.
- TC가 있는데 지정돼 있거나, 어떤 TC도 쓰지 않는 값을 가리키는 지정은 '주의'로 알린다(지정은 지우지 않음).
- CLI `coverage`는 모든 source를 합쳐 보고(`--source`로 좁힘), 대시보드 Coverage 화면은 현재 Suite만 본다. 칸을 누르면 TC 목록(눌러서 행으로 이동)과 지정·해제.

## 규칙과 영향

규칙(기획·정책)이 바뀌었을 때 다시 볼 TC를 찾는다. 고치는 일은 아래 "수정안".

1. 설정에 규칙 탭을 추가하고 `init --apply`로 탭·헤더를 만든다. 규칙은 TC 시트와 다른 탭에 한 행씩 적는다(TC 시트에는 규칙 ID 열을 두지 않는다).

   ```json
   "rules": { "sheet": "규칙" }
   ```

   선택 키: `idColumn`(기본 `규칙 ID`), `columns`(기본 `규칙 ID | 기능 | 규칙 내용 | 출처 | 상태`), `contentColumns`(바뀌면 분류할 열, 기본 `규칙 내용`), `spreadsheetId`.
2. `sync`(source를 고르지 않았을 때)가 규칙 탭도 함께 동기화한다. 로컬은 `<dataDir>/rules/`(tcs·history·classifications.json, Git 포함). **규칙 버전 = 규칙 행의 Revision**이다. 출처·상태처럼 내용 열이 아닌 열만 바뀌면 버전은 오르지만 분류할 변경은 아니다.
3. 내용 열이 바뀌면 사람이 분류한다: `classify <규칙> <rN> <의미|표현>`(대시보드 '규칙 영향' 화면의 버튼도 같음). 분류 전에는 연결된 TC를 '분류 대기'로 둔다. 규칙 삭제는 분류 없이 의미 변경으로 본다.
4. TC를 규칙에 연결한다: `link <TC> <규칙> --apply`(현재 버전으로 검토 표시, 검토자는 Git `user.name` 또는 `--by`). 후보는 `link-candidates`(규칙과 TC 글자의 2글자 조각·숫자 일치, LLM 없음)로 보고 사람이 승인한다.
5. `impact`로 본다: **다시 볼 TC**(의미가 바뀐 규칙에 연결됐고 검토 버전이 뒤처짐), 분류 대기, 연결 오류(없는 규칙 등), **연결 없음**(어떤 규칙에도 연결 안 됨: 규칙이 바뀌어도 찾지 못함). 대시보드는 '규칙 영향' 화면.
6. TC를 고쳤거나 고칠 필요가 없으면 `review <TC> [--rule 규칙] --apply`로 검토 버전을 올린다. 맥락 칸이 바뀌므로 다음 sync에서 TC Revision이 오른다.

연결 기반 식별의 한계: 연결이 빠지거나 틀리면 영향도 빠지거나 틀리고, 연결된 TC가 모두 고칠 대상인 것도 아니다. 합성 표본으로 잰 기준선이 아래에 있다.

### 합성 표본: 로그인 잠금 정책

`examples/lockout/`에 가상의 규칙 5개(v1→v2: LOCK-01 5회→3회 의미 변경, LOCK-02 표현만, LOCK-03 안내에 남은 시간 추가, LOCK-05 출처만)와 TC 21개, 정답표 `answers.json`(영향 TC·기대 변경·참 연결)이 있다. 실제 제품과 무관한 합성 데이터다.

```powershell
node examples/lockout/setup.ts <빈 폴더> --classify   # v1 sync → 규칙 탭 v2로 교체 → sync → 정답표대로 분류
node src/cli.ts impact --config <폴더>/config.json
node src/cli.ts rules-eval examples/lockout/answers.json --config <폴더>/config.json
```

기준선(2026-12-13): 정답 영향 TC 10개 중 맞힘 5·누락 5·오탐 3(재현율 50%, 정밀도 63%). 누락은 연결 없음 2·다른 규칙에만 연결 3, 오탐은 연결은 맞지만 바꿀 필요 없는 TC 2·잘못 연결 1. 연결이 없거나 틀린 영향 TC 5개 중 3개는 키워드 후보에 정답 규칙이 나왔다. 표본과 정답표를 같은 작성자(Claude)가 만들었으므로 자기 채점이며 실제 TC에서의 성능을 뜻하지 않는다.

## 수정안 (회복)

깨지거나 오래된 TC를 현재 규칙에 맞게 고치는 제안을 사람이 통째로 승인·거절한다. 제안은 사람이나 대화 중의 Claude·Codex가 쓴다(도구가 LLM을 부르지는 않음).

1. 초안(JSON 객체 또는 배열)을 쓴다. 필드: `tc`, `kind`(`modify` 수정 · `add` 추가 · `deprecate` 폐기 · `no-change` 변경 없음 · `undecided` 판단 보류), `author`(`human`·`claude`·`codex`), `changes: [{field, after, reason}]`(수정·추가만, 이유 필수, `before`를 적으면 지금 값과 같아야 함), `rules`(규칙 ID, 생략하면 TC 연결 중 검토 버전이 뒤처진 것), `kept`(유지한 의도), `changed`(바뀐 의도, 폐기 이유), `undecidedReason`(판단 보류 이유). ID·맥락·실행 값 열은 바꾸지 않는다.
2. `propose <초안.json> --apply`가 지금 TC의 Revision·내용 해시·before와 규칙 버전(`from` 검토 버전 → `to` 현재 버전)을 채워 `<Suite dataDir>/proposals/<ID>.json`(Git 포함)에 둔다.
3. 대시보드 '수정안' 화면(또는 `proposals`·`approve`·`reject`)에서 Before/After와 이유를 보고 **통째로** 승인하거나 거절한다. 승인 전에 After를 고칠 수 있고, 고친 내용은 수정안에 남는다. 판단 보류는 승인할 수 없고 남은 일로 보인다.
4. 승인하면 로컬 JSON에만 쓴다: 수정은 필드, 추가는 새 TC, 폐기는 맥락 `status: "deprecated"`와 `reason`, 변경 없음은 그대로. 모두 맥락 `requirements`의 검토 버전을 `to`로, 검토자(Git `user.name`)·날짜와 함께 올린다. 시트에는 기존 Preview → 적용(`sync --apply`)으로 나간다.
5. **거부**: 수정안을 만든 뒤 대상 TC의 내용·Revision이 바뀌었거나, 규칙 버전이 바뀌었거나, 추가할 ID가 생겼으면 적용하지 않는다(아무것도 쓰지 않음). 최신 TC로 초안을 다시 쓴다.

합성 표본에는 Claude가 쓴 초안 14개(`examples/lockout/proposals.draft.json`: 수정 10·변경 없음 2·판단 보류 1·추가 1)가 있다. 모두 승인하면 '다시 볼 TC'는 판단 보류한 LG-13만 남는다.

```powershell
node src/cli.ts propose examples/lockout/proposals.draft.json --apply --config <폴더>/config.json
node src/cli.ts proposals --config <폴더>/config.json
```

### 초안 작업 묶음과 채점 (LLM 호출 없음)

- `draft-context [--all] [--out 파일]`: 초안 작성자(사람·대화 중의 Claude/Codex)에게 줄 묶음 JSON. 기본은 다시 볼 TC·분류 대기·연결 오류 TC와, 의미가 바뀐 규칙의 키워드 후보 TC(`reason: candidate`). `--all`은 폐기되지 않은 TC 전부. 바뀐 규칙의 변경 전후, 초안 형식·작성 지침이 함께 들어간다. 맥락 열과 실행 값 열은 넣지 않으며, 이 묶음이 외부 모델에 보내도 되는 범위의 기준이다. `--out` 파일은 덮어쓰지 않는다.
- `proposals-eval <정답표.json> <초안.json>`: 정답표 `impacted[].accept`(대안 배열, 각 대안은 `{"<필드>": {"has": [...], "not": [...]}}`)로 초안 적용 후의 TC를 채점한다. 맞음·틀린 수정·놓침(변경 없음이라 함)·판단 보류·초안 없음, 정답표 밖 TC의 불필요한 변경과 추가 제안을 나눠 보인다. 문구 검사이므로 의미 판단이 아니며, 같은 작성자가 정답표와 초안을 쓰면 자기 채점이다.
- 호출 여부와 역제안은 [LLM 활용 계획](docs/plan/2026-12-13-llm-usage-plan.md).

```powershell
node src/cli.ts draft-context --all --out <폴더>/packet.json --config <폴더>/config.json
node src/cli.ts proposals-eval examples/lockout/answers.json examples/lockout/proposals.draft.json --config <폴더>/config.json
```
