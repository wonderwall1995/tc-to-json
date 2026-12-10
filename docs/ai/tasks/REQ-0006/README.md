# REQ-0006: CED 참조 검증·역조회

- 상태: 완료
- 목표: 맥락 열의 db·ced 참조를 ced/ 노트와 대조해 없는 참조를 보고하고, 컬럼·노트로 걸린 TC를 역조회한다

## 완료 조건

- [x] `src/ced.ts`: `cedDir`(기본 `ced`)의 `<제품>/<키>.md` frontmatter(appearsIn·status) 읽기, 목차·frontmatter 없는 파일 건너뜀
- [x] `ced-check`: 오류(없는 노트·맥락 형식·대소문자만 다른 컬럼, exit 2)와 주의(모호한 키·확인 안 된 노트·CED에 없는 컬럼) 구분
- [x] `refs <컬럼|테이블|노트>`: 직접 참조와 노트↔컬럼 경유 역조회
- [x] 설정 `cedDir` 검증, README·ced/README 설명, 테스트·CLI 실제 확인

## 결정

decisions.md 2026-12-11 CED 참조 검증·역조회.

## 현재 상태·다음 시작점

완료. 실제 dbviewer-tagger CED를 복사해 확인하지는 않음(형식은 dbviewer-tagger 생성 코드 기준 합성 표본으로 확인). 대시보드 화면 연결은 backlog 후보.

## 세션 이력

[sessions/](sessions/)에서 시각·도구별 기록을 확인한다.