# REQ-0001: 외부 연동 환경과 저장·버전 구조 설계

- 상태: 완료
- 목표: Google Sheets·TestRail 연결 방식, DB 필요성, 코드 변경 추적, 버전 백업, context enrichment 연계 방향을 정한다

## 완료 조건

- [x] Sheets 자동 접근 가능 여부와 환경 확인
- [x] 6개 항목 설계 검토안 작성: [design.md](design.md)
- [x] 원본 위치(Sheets)·인증 방식(서비스 계정) 결정, DB 불필요로 정리
- [x] 입체 TC/JSON 스택 역제안 합의
- [x] Sheets 연결 구성은 REQ-0002로 이관(사용자 서비스 계정 준비 대기)

## 결정

- 원본 = Google Sheets, 인증 = 서비스 계정 (decisions.md). 나머지는 design.md 개정 1의 제안 단계.

## 현재 상태·다음 시작점

완료. 결정은 docs/ai/decisions.md. 구현은 REQ-0002.

## 세션 이력

[sessions/](sessions/)에서 시각·도구별 기록을 확인한다.
