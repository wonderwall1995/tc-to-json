# REQ-0012: Health 화면 분리와 Suite별 열 숨김·화면 Header

- 상태: 완료
- 목표: Health는 좌측 Health 화면에서 확인하고, 행 화면 위 새 Header에서 Suite별로 열을 숨기거나 다시 보일 수 있다

## 완료 조건

- [x] 왼쪽 '화면'에 Health 추가, Health 화면(상태별 개수 칩·필터·TC별 진단 사유, 행 클릭 시 상세). 행 표의 Health 열·필터 제거, 상세 사유 유지
- [x] 화면 헤더(`view.header`): app.header 아래·왼쪽 사이드바 오른쪽, 화면 이름·Suite와 화면별 조작
- [x] 열 숨김(행 화면 '열 표시'): Suite별, 대시보드 표시만, `<dataDir>/view.json`, 값 있는 열은 "Row에 값이 있는 상황입니다. 숨기겠습니까?" 확인, ID 열 불가, 모두 보이기, 새로 고침 후 유지
- [x] 기획 조정 기록(backlog 2026-12-13 개정, decisions), README·도움말·UI 검사 ID 갱신, API 시험

## 결정

- 열 숨김은 대시보드 표시만(사용자 선택). JSON·시트·동기화·검색·상세(JSON·편집)는 그대로.
- 시트 현재 상태를 읽는 버튼은 보류(사용자 '일단 대기'). 지금은 Preview 화면만 시트를 읽는다.
- 세부(Claude): 설정 위치 `<Suite dataDir>/view.json`(Git 포함), 깨진 파일은 목록을 막지 않고 모든 열 표시 + 주의. decisions.md 2026-12-13 항목.

## 현재 상태·다음 시작점

구현·검증 완료, 미커밋. 남은 검증은 [unverified.md](unverified.md). 다음: 사용자 확인 후 커밋 여부, 보류한 시트 읽기 버튼을 다시 꺼낼지.

## 세션 이력

[sessions/](sessions/)에서 시각·도구별 기록을 확인한다. 최신: [2026-12-12_203153_UTC_claude_f3a9de84](sessions/2026-12-12_203153_UTC_claude_f3a9de84.md)
