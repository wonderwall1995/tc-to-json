# REQ-0011: TestCase Health 진단

- 상태: 완료
- 목표: TC마다 VALID·STALE·BROKEN·CONFLICTED·UNVERIFIED·DEPRECATED 상태를 진단으로 산출해 Pass/Fail과 분리해 보여 준다. 이어서(사용자 요청) JS/TS SAST 발견 정리와 Coverage 연계(DEPRECATED 제외, 적용 대상·누락 후보·적용 대상 아님).

## 완료 조건

- [x] 진단 엔진 `src/health.ts`: 여섯 상태, 우선순위(DEPRECATED > BROKEN > CONFLICTED > STALE > UNVERIFIED > VALID), TC별 사유 목록
- [x] 사람이 관리할 열을 늘리지 않음: DEPRECATED·검토 표시는 맥락 JSON 키(`status`, `reviewedAt`)로만
- [x] CLI `health [--sheet] [--all]`(시트는 읽기만), BROKEN·CONFLICTED 있으면 종료 코드 2
- [x] 대시보드: 행 표 Health 열·상태 필터, 상세 패널 사유, Preview 후 CONFLICTED 반영, 도움말 Health 절
- [x] 단위·API 시험, CLI(실제 시트 읽기 포함)·브라우저 확인, README·결정 기록 (1단계, `367c2eb` 커밋·푸시)
- [x] JS/TS SAST 발견 3건을 예외 없이 코드로 해결(토큰 `timingSafeEqual`, 스냅샷 ID 검사 분해, 시험 `includes`) → security passed
- [x] Coverage: DEPRECATED 제외, 칸 분류(적용 대상·누락 후보·적용 대상 아님), `<dataDir>/coverage.json` 지정·해제, CLI `coverage`·`not-applicable`, 대시보드 Coverage 화면(축 선택·교차표·칸 상세·지정/해제·TC로 이동)

## 결정

- 사용자 선택: DEPRECATED처럼 사람만 아는 사실은 맥락 JSON 키에 둔다(`{"status":"deprecated","reason":"…"}`). 새 시트 열·로컬 전용 파일은 택하지 않음. Coverage 칸의 '적용 대상 아님'은 TC가 아니라 축 교차 칸의 사실이라 TC 맥락이 아닌 별도 파일로 다룸.
- 사용자 선택(2단계): '적용 대상 아님'은 `<dataDir>/coverage.json`(Git 포함, 시트 동기화 안 함), Coverage는 CLI와 대시보드 모두. 세부(Claude): 축 순서 무관, 폐기 TC만 있는 칸은 누락 후보(+폐기 표시), TC가 있는 칸의 지정·쓰이지 않는 값의 지정은 주의로만 알림, 대시보드는 현재 Suite 기준.
- Claude 결정(세부): 판정 근거·우선순위, STALE 해제를 위한 맥락 `reviewedAt`(YYYY-MM-DD, 그날 끝까지 검토한 것으로 봄), CONFLICTED는 시트를 읽었을 때만(CLI `--sheet`, 대시보드는 그 Suite의 마지막 Preview), CED 노트가 하나도 없으면 참조를 BROKEN이 아닌 UNVERIFIED로. [decisions](../../decisions.md) 2026-12-12.

## 현재 상태·다음 시작점

1단계(Health)는 `367c2eb`로 커밋·푸시. 2단계(SAST 정리·Coverage 연계) 구현·검증 완료, 미커밋(커밋 요청 대기). 후속 후보: backlog 6 영향 분석·수정 제안, Execution Record, 맥락 키 확장.

## 세션 이력

[sessions/](sessions/)에서 시각·도구별 기록을 확인한다.
