# REQ-0011: TestCase Health 진단

- 상태: 완료
- 목표: TC마다 VALID·STALE·BROKEN·CONFLICTED·UNVERIFIED·DEPRECATED 상태를 진단으로 산출해 Pass/Fail과 분리해 보여 준다

## 완료 조건

- [x] 진단 엔진 `src/health.ts`: 여섯 상태, 우선순위(DEPRECATED > BROKEN > CONFLICTED > STALE > UNVERIFIED > VALID), TC별 사유 목록
- [x] 사람이 관리할 열을 늘리지 않음: DEPRECATED·검토 표시는 맥락 JSON 키(`status`, `reviewedAt`)로만
- [x] CLI `health [--sheet] [--all]`(시트는 읽기만), BROKEN·CONFLICTED 있으면 종료 코드 2
- [x] 대시보드: 행 표 Health 열·상태 필터, 상세 패널 사유, Preview 후 CONFLICTED 반영, 도움말 Health 절
- [x] 단위·API 시험, CLI(실제 시트 읽기 포함)·브라우저 확인, README·결정 기록

## 결정

- 사용자 선택: DEPRECATED처럼 사람만 아는 사실은 맥락 JSON 키에 둔다(`{"status":"deprecated","reason":"…"}`). 새 시트 열·로컬 전용 파일은 택하지 않음. Coverage 칸의 '적용 대상 아님'은 TC가 아니라 축 교차 칸의 사실이라 이번 범위에서 제외.
- Claude 결정(세부): 판정 근거·우선순위, STALE 해제를 위한 맥락 `reviewedAt`(YYYY-MM-DD, 그날 끝까지 검토한 것으로 봄), CONFLICTED는 시트를 읽었을 때만(CLI `--sheet`, 대시보드는 그 Suite의 마지막 Preview), CED 노트가 하나도 없으면 참조를 BROKEN이 아닌 UNVERIFIED로. [decisions](../../decisions.md) 2026-12-12.

## 현재 상태·다음 시작점

구현·검증 완료(미커밋, REQ-0010 미커밋 변경과 같은 작업 트리). security의 JS/TS SAST 발견 3건은 기존 코드(snapshot.ts 정규식, server.ts 토큰 비교, dashboard.test.ts)라 이번 범위 밖으로 남김. 후속 후보: Coverage에서 DEPRECATED TC 제외, '적용 대상 아님' 칸 표시, backlog 6 영향 분석.

## 세션 이력

[sessions/](sessions/)에서 시각·도구별 기록을 확인한다.
