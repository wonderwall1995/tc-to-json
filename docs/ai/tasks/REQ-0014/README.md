# REQ-0014: 수정안 형식·검토·적용 (회복 흐름 2부)

- 상태: 완료
- 목표: 근거가 붙은 수정안을 대시보드에서 검토해 승인한 것만 기존 Preview·적용으로 반영하고, 수정안 이후 TC나 규칙이 바뀌면 적용을 거부한다

선행: [REQ-0013](../REQ-0013/README.md)(규칙 탭·TC 연결·영향 식별·합성 표본). LLM 호출은 보류(REQ-0015에서 논의). 이번 수정안은 사람 또는 대화 중의 Claude/Codex가 작성해 넣는다.

## 완료 조건

- [x] 1. 수정안 형식: 대상 TC·출발 Revision, 규칙 ID·이전/새 버전, 종류(수정·추가·폐기·변경 없음·판단 보류), 필드별 Before/After와 이유, 유지한 의도·바뀐 의도, 판단 보류 사유, 작성자(human/claude/codex). 저장 위치·형식은 착수 시 확정. → `<Suite dataDir>/proposals/<ID>.json`, 초안 + `propose`가 기준을 채움(decisions 2026-12-13 수정안 형식·저장).
- [x] 2. 검토 화면: 대시보드에서 수정안을 Before/After로 보고 통째로 승인·거절한다. 승인 전에 After를 고칠 수 있다. 판단 보류는 승인 대상이 아니라 남은 일로 표시한다.
- [x] 3. 적용: 승인한 것만 로컬 JSON에 쓴다(폐기는 맥락 `status: deprecated`, 추가는 새 TC JSON). 적용과 함께 `requirements` 검토 버전·검토자(Git `user.name`)를 갱신한다. 시트에는 기존 Preview → 적용으로 나간다.
- [x] 4. 변경 거부: 수정안을 만든 뒤 대상 TC의 Revision·내용이나 규칙 버전이 바뀌었으면 적용하지 않는다.
- [x] 5. 흐름 검증(성공 기준): 위 거부, 승인한 것만 반영, 판단 보류 유지를 시험으로 증명한다. REQ-0013 합성 표본에 대해 수작업 수정안으로 끝까지 한 번 돌린다.
- [x] 6. 문서·시험, verify 통과.

## 결정

- 2026-12-13 사용자: 회복 흐름을 REQ-0013·0014로 나눔. 수정안은 통째 승인(승인 전 After 수정 가능), 작성자 표시, 폐기=deprecated는 Claude 기본값으로 진행. 세부는 REQ-0013 결정 참조.

## 현재 상태·다음 시작점

완료(미커밋, 커밋은 사용자 요청 시). 세션 [2026-12-12_213638_UTC_claude_de40a73b](sessions/2026-12-12_213638_UTC_claude_de40a73b.md).

- 구현: `src/proposals.ts`(형식·저장·초안 고정·거부 판정·승인·거절), CLI `propose`·`proposals`·`approve`·`reject`, 대시보드 '수정안' 화면·API, 표본 초안 `examples/lockout/proposals.draft.json`(Claude 작성 14개), 시험 `test/proposals.test.ts`(5개).
- 흐름 검증(성공 기준): 거부(TC 내용 변경·규칙 새 버전·추가 ID 생김, 아무것도 쓰지 않음), 승인한 것만 반영(거절한 TC 그대로), 판단 보류 유지를 시험으로 증명. 표본에서 14개 중 판단 보류를 뺀 13개 승인 → '다시 볼 TC'는 LG-13만, sync로 시트 추가 1·수정 12·Revision 13.
- 결정: decisions 2026-12-13 '수정안 형식·저장', '수정안 검토·적용'.
- 미검증([누적 목록](unverified.md)).
- 다음: REQ-0015(LLM 호출 여부·제공자·비용·외부 전송 범위 논의). 표본 정답표의 `expected`와 수정안 After를 비교하는 채점은 아직 없음(REQ-0015 평가에서).
## 세션 이력

[sessions/](sessions/)에서 시각·도구별 기록을 확인한다. 최신: [2026-12-12_213638_UTC_claude_de40a73b](sessions/2026-12-12_213638_UTC_claude_de40a73b.md)
