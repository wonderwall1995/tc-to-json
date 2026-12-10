# REQ-0003: 검사 등록과 변경 이력·복원

- 상태: 완료
- 목표: pnpm test·typecheck가 checks.json으로 verify되고, TC 정의 변경이 Revision·History로 남아 특정 시점으로 복원된다

## 완료 조건

- [x] `docs/ai/checks.json`에 unit tests(`pnpm test`)·type check(`pnpm typecheck`) 등록, 하네스 `verify .`에서 두 검사 통과(security는 기존대로 등록, TypeScript SAST 어댑터 부재로 known_gaps_only)
- [x] 실행 값 열 지정: 설정 `executionColumns`(기본 `["결과"]`), 이 열만 바뀌면 Revision 유지
- [x] History(`<dataDir>/history/<ID>.jsonl`, Git 포함)를 Base(`.sync/`)와 분리, `sync --apply` 때 정의 변경·삭제를 Revision으로 기록(출처 표시, 누락 시 다음 sync가 따라잡음)
- [x] `history <ID> [--rev N]`, `restore <ID> --rev N [--apply]`(Before/After, JSON만 변경, 시트는 다음 sync가 반영, 삭제된 TC 되살리기 포함)
- [x] TC JSON·이력 줄에 `schemaVersion: 1`, 모르는 버전은 반영 차단, 이전 형식(버전 없음)은 그대로 읽음
- [x] 단위 테스트(이력·복원 7개 추가, 전체 43개)·타입 검사 통과, 파일 공급자로 CLI 흐름 실제 실행

## 결정

decisions.md 2026-12-11 항목: History 위치(도구 파일 + Git, 사용자 선택), executionColumns 기본 결과(사용자 선택), 기록 시점·restore 방식·schemaVersion(Claude 결정), 후속 순서(웹 대시보드 → 대량 삭제 안전장치, 사용자 지정).

## 현재 상태·다음 시작점

구현·자동 검사·파일 공급자 CLI 확인 완료. 실제 Google 시트에서는 아직 실행하지 않았다(첫 `sync --apply` 때 TC 3개가 기준 r1로 기록되고, 이후 `data/history/`를 커밋하면 된다). 커밋·푸시 완료(2026-12-11, 사용자 요청). 다음 REQ: 웹 대시보드·로컬 API(시작 전 정할 것: 호출할 다른 웹의 정체), 그다음 대량 삭제 안전장치.

## 세션 이력

[sessions/](sessions/)에서 시각·도구별 기록을 확인한다.
