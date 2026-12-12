# REQ-0013 남은 검증

확인하지 못한 범위. 확인한 항목은 지우지 않고 아래 '확인함'으로 옮긴다(날짜·방법).

- 실제 Google Sheets에서 규칙 탭 생성(`init --apply`)·동기화·규칙 행 수정 → 새 버전. 지금까지는 file provider 합성 표본으로만 확인.
- 실제 TC·규칙에서 키워드 연결 후보의 품질(합성 표본에서도 오탐 후보가 있음: LG-05 → LOCK-01, PW-01 → LOCK-01 등).
- 규칙·TC가 많을 때(수백~수천) `impact`·`link-candidates`·대시보드 '규칙 영향' 응답 시간.
- 대시보드에서 규칙 탭의 대량 삭제·비우기 확인(지금은 CLI로 안내만 하고 적용 버튼을 끔).
- 여러 Suite 사이를 전환할 때 '규칙 영향' 화면(현재 Suite만 보이는지), 좁은 화면 배치.
- '검토 버전 r1인데 r2 검토됨' 문구 수정 뒤 대시보드 화면 재촬영(단위 시험·verify만 다시 통과).
- 기준선은 같은 작성자가 만든 표본·정답표의 자기 채점: 다른 사람이 만든 표본이나 실제 기획 변경으로 다시 잴 필요.

## 확인함

- 2026-12-13: 합성 표본 CLI 전 흐름(setup → rules → impact → classify → link-candidates → rules-eval → review·link → sync·init), headless Edge 대시보드 '규칙 영향'·Health 화면(페이지 오류 0).
