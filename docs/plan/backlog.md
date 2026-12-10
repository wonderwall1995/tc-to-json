# 추가 작업 목록

아직 시작하지 않은 후속 작업이다. 각 항목은 시작할 때 독립 REQ로 만든다(`/req` 또는 `$req`). 근거: [추가 기획 검토](2026-12-10-additional-planning.md).

현재 진행 중: REQ-0002 실제 Google Sheets 데이터 행 동기화 검증(우선순위 1).

| 순위 | 작업 | 완료의 모습 | 시작 전 정할 것 |
| --- | --- | --- | --- |
| 2 | 검사 등록·Git 기준점 | `docs/ai/checks.json`에 `pnpm test`·`pnpm typecheck` 등록, 하네스 verify 통과, 첫 커밋 | 커밋 범위·시점(사용자 승인) |
| 3 | 변경 이력·복원 | TC Revision(정의 필드만 기준)과 History 저장, 특정 시점으로 복원. Base(병합용)와 History(복원용) 분리. JSON에 Schema Version | 결과 열처럼 실행 값인 열의 지정 방식, History 저장 위치(도구 관리 파일 vs Git) |
| 4 | CED 참조 검증·역조회 | `ced/<제품>/` 노트와 맥락 `db`·`ced` 대조(없는 참조 보고), "이 컬럼·노트에 걸린 TC" 역조회 | 실제 CED 파일 복사 |
| 5 | TestCase Health 진단 | VALID·STALE·BROKEN·CONFLICTED·UNVERIFIED·DEPRECATED를 진단으로 산출, Pass/Fail과 분리, 사람이 관리할 필드를 늘리지 않음 | DEPRECATED·"적용 대상 아님"처럼 사람만 아는 사실을 어디에 표시할지 |
| 6 | 변경 영향 분석·수정 제안 | 외부 변경 → 영향 TC 식별 → 진단 → 근거·Before/After Diff를 가진 수정안 → 사람 승인 → 동기화 | 감지 대상(CED, 대상 저장소 diff) |

함께 남은 후보(순위 미정):

- Coverage: 빈 칸을 적용 대상·누락 후보·적용 대상 아님으로 구분.
- Execution Record: 결과를 TC 버전 × 환경별 실행 기록으로 분리.
- 맥락 키 확장: `api`, `ui`, `requirements`.
- 충돌 해결 명령(resolve), 버전 백업(탭 복제·스냅샷), TC 자동 작성(clone + 토큰 절약 원칙).
- 명령 이름 후보: `doctor`(진단), `impact`(영향), `repair`(수정 제안) — 즉시 구현 대상 아님.
