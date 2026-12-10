# REQ-0002: TypeScript 골격과 Sheets-JSON 양방향 동기화 핵심

- 상태: 인수인계 대기
- 목표: 행 JSON 저장소, 3-way 병합, 조각 참조, 축 교차 보기, Sheets 연결 모듈을 갖춘 CLI 골격이 테스트로 검증된다

## 완료 조건

- [x] TypeScript 골격(빌드 없이 Node 직접 실행), 의존성: google-auth-library / dev: typescript, @types/node
- [x] 행 JSON 저장소 + base 스냅샷, 필드 단위 3-way 병합, 반영 직전 재읽기 충돌 검사, 바뀐 셀만 쓰기
- [x] 조각 @참조(1단계, 한글 ID), 축 교차 보기(coverage)
- [x] Sheets 연결 모듈(서비스 계정) 작성 — 실제 호출은 키 준비 후 확인
- [x] 단위 테스트 21개·타입 검사 통과, 파일 공급자로 CLI 실제 실행
- [x] 실제 Google Sheets 연결·읽기 확인(미리 보기)
- [ ] 실제 시트 쓰기(--apply)·양방향 편집 확인

## 결정

docs/ai/decisions.md 2026-12-10 항목(평면/입체, 3-way 병합, CED 복사, 의존성 위임, 자동 작성 원칙).

## 현재 상태·다음 시작점

구현·자동 검사 완료, 실제 시트 연결·헤더 쓰기 확인. 남은 완료 조건: 실제 데이터 행 sync(시트→JSON, JSON→시트, 양쪽 편집·충돌). 후속 기능은 이 작업에 넣지 않고 docs/plan/backlog.md의 독립 REQ로 진행.

## 세션 이력

[sessions/](sessions/)에서 시각·도구별 기록을 확인한다.
