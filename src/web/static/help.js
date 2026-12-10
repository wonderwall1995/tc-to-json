// Help popover for the left sidebar "?" button: what Suite / TestCase / fields mean in QA terms
// (ISTQB wording where it applies) and where each piece is kept. Text only, no data.

const HELP = [
  {
    title: "한눈에 보는 구조",
    body: [
      ["pre", "작업공간(제품)\n └ Suite — 테스트 묶음\n     └ TestCase — 시트 1행 = JSON 1개\n         └ 필드 — 시트의 열\n\n보관 위치: Suite ↔ Google Sheets 파일의 시트 탭"],
      ["p", "내용(무엇을 검사하나)과 보관 위치(어디에 적혀 있나)를 나눠서 봅니다. 파일 하나에 탭 여러 장이든, 탭마다 파일이 따로든 구조는 같습니다."],
    ],
  },
  {
    title: "Suite (테스트 스위트)",
    body: [
      ["p", "함께 관리·실행하는 TestCase 묶음입니다. 예: 로그인, 결제, 관리자."],
      ["p", "이 도구에서는 Suite 하나가 Google Sheets의 시트 탭 한 장과 연결됩니다(설정 파일의 sources 한 줄). 왼쪽 Suite 목록이나 아래 ‹ › 버튼으로 옮겨 다닙니다."],
    ],
  },
  {
    title: "TestCase (테스트 케이스)",
    body: [
      ["p", "ISTQB 정의: 사전 조건, 입력, 동작, 기대 결과, 사후 조건의 묶음. 무엇을 어떤 순서로 하고 무엇이 나와야 통과인지를 적은 한 단위입니다."],
      ["p", "이 도구에서는 시트의 한 행이 TestCase 하나이고, 로컬에 JSON 파일 하나로 사본이 있습니다. ID 열로 구분합니다."],
    ],
  },
  {
    title: "필드(열)와 QA 개념",
    body: [
      ["dl", [
        ["ID", "TestCase 식별자. 바꾸면 다른 TC가 됩니다."],
        ["대·중·소분류", "테스트 대상 분류(기능 영역 → 세부). coverage 교차표의 축입니다."],
        ["사전 조건", "Precondition. 시작 전에 갖춰져 있어야 하는 상태(계정, 데이터, 화면)."],
        ["동작", "Test steps. 사람이 하는 입력·조작의 순서."],
        ["기대 결과", "Expected result. 통과·실패를 가르는 판정 기준."],
        ["테스트데이터", "Test data. 동작에 넣는 구체적인 값."],
        ["결과", "실행 결과(Pass/Fail 등). TestCase의 정의가 아니라 실행 값이라 바뀌어도 Revision이 오르지 않습니다."],
        ["비고", "자유 메모."],
        ["맥락", "추적성(traceability). 이 TC가 확인하는 DB 컬럼·CED 노트를 JSON으로 적어, 거꾸로 '이 컬럼에 걸린 TC'를 찾게 합니다."],
        ["환경", "Test environment. 어디서 돌리는지(dev, live 등)."],
      ]],
      ["p", "기본 열 구성 기준입니다. 열 이름은 설정의 columns를 따릅니다."],
    ],
  },
  {
    title: "정의와 실행은 다릅니다",
    body: [
      ["p", "정의: 무엇을 어떻게 검사하나(사전 조건·동작·기대 결과…). 바뀌면 Revision(r1, r2…)이 오르고 이력에서 되돌릴 수 있습니다."],
      ["p", "실행: 언제·어디서 돌려 어떤 결과였나. 지금은 '결과' 열 하나만 있고, 실행 기록을 따로 쌓는 것은 후속 작업입니다."],
    ],
  },
  {
    title: "재사용과 연결",
    body: [
      ["p", "조각(@이름): 여러 TC가 같이 쓰는 공통 단계(shared steps). 조각 탭에 한 번 적고 칸에서 @이름으로 부릅니다. 한 단계만 펼칩니다."],
      ["p", "사전 조건에 다른 TC의 ID를 적으면(예: signup-001의 계정 사용) TC 사이의 의존이 됩니다. 아직 자동으로 묶지는 않습니다."],
    ],
  },
  {
    title: "어디에 저장되나",
    body: [
      ["dl", [
        ["Google Sheets", "원본이자 동료와 보는 면. 파일 안의 탭이 Suite와 연결됩니다."],
        ["JSON (data/…/tcs)", "행 하나당 파일 하나인 로컬 사본. Git으로 변경이 남습니다. 이 화면은 이것을 읽습니다."],
        ["이력 (data/…/history)", "TC 정의의 Revision 기록. 복원에 씁니다."],
        ["Preview → 적용", "시트와 JSON의 차이를 칸 단위로 보고, 확인한 뒤에만 양쪽을 맞춥니다. 같은 칸을 양쪽에서 다르게 고치면 충돌로 남깁니다."],
      ]],
    ],
  },
  {
    title: "Coverage",
    body: [
      ["p", "분류 축을 교차한 표에서 비어 있는 칸은 확정된 결손이 아니라 '누락 후보'입니다. 적용 대상이 아니어서 빈 칸일 수도 있습니다."],
    ],
  },
];

function node(kind, value) {
  if (kind === "dl") {
    const dl = document.createElement("dl");
    for (const [term, desc] of value) {
      const dt = document.createElement("dt");
      dt.textContent = term;
      const dd = document.createElement("dd");
      dd.textContent = desc;
      dl.append(dt, dd);
    }
    return dl;
  }
  const el = document.createElement(kind);
  el.textContent = value;
  return el;
}

export function mountHelp(slot) {
  const wrap = document.createElement("div");
  wrap.className = "help";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "help-btn";
  button.textContent = "?";
  button.title = "도움말: Suite·TestCase 구조";
  button.setAttribute("aria-label", "도움말: Suite·TestCase 구조");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("data-ui-id", "sidebar.help");

  const pop = document.createElement("div");
  pop.className = "help-pop";
  pop.id = "help-pop";
  pop.setAttribute("role", "tooltip");
  pop.setAttribute("data-ui-id", "sidebar.help.panel");
  button.setAttribute("aria-describedby", pop.id);
  const head = document.createElement("div");
  head.className = "help-head";
  head.textContent = "tc-to-json 구조 도움말";
  pop.append(head);
  for (const section of HELP) {
    const sec = document.createElement("section");
    const h = document.createElement("h4");
    h.textContent = section.title;
    sec.append(h, ...section.body.map(([k, v]) => node(k, v)));
    pop.append(sec);
  }
  const foot = document.createElement("p");
  foot.className = "help-foot";
  foot.textContent = "클릭하면 고정 · Esc로 닫기";
  pop.append(foot);

  let pinned = false;
  let hover = false;
  const sync = () => {
    if (document.body.hasAttribute("data-inspecting")) { pinned = false; hover = false; }
    const open = pinned || hover;
    pop.classList.toggle("open", open);
    button.classList.toggle("on", pinned);
    button.setAttribute("aria-expanded", String(open));
  };
  button.addEventListener("click", () => { pinned = !pinned; sync(); });
  for (const el of [button, pop]) {
    el.addEventListener("mouseenter", () => { hover = true; sync(); });
    el.addEventListener("mouseleave", () => { hover = false; sync(); });
  }
  button.addEventListener("focus", () => { hover = true; sync(); });
  button.addEventListener("blur", () => { hover = false; sync(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && (pinned || hover)) { pinned = false; hover = false; sync(); }
  });
  document.addEventListener("pointerdown", (e) => {
    if (pinned && !wrap.contains(e.target)) { pinned = false; sync(); }
  });

  wrap.append(button, pop);
  slot.append(wrap);
}
