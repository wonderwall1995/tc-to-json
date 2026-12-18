// Dev-only UI inspector. Served and loaded only by `serve --dev` (pnpm dev).
// Point at the dashboard to see a UI's name and ID; click to copy the ID to the clipboard.
// While on, clicks/inputs/keys on the dashboard are blocked so nothing runs by accident.
//
// Registered UI: data-ui-id="<id>" on the element (data-ui-instance for repeated items such as one
// per Suite or TC) plus an entry here. Any other meaningful element inside a registered area is still
// picked, with a derived ID "<area id>/<element>" marked 미등록; register it when it needs a fixed ID.
const UI_NAMES = {
  "tools.row-add": ["빈 행 하나 추가 R+", "app.js#addSingleRow"],
  "modal.display": ["열/행 숨김 범위 관리", "app.js#openColumnsMenu"],
  "display.columns": ["컬럼 숨김 범위", "app.js#openColumnsMenu"],
  "display.rows": ["행 숨김 범위", "app.js#openColumnsMenu"],
  "modal.protected-save": ["보호 시트 JSON 저장 확인", "app.js#api"],
  "columns.menu": ["컬럼 관리 메뉴", "app.js#columnMenu"],
  "detail.column.json": ["공통 컬럼 JSON", "app.js#showColumn"],
  "modal.manage": ["TC 행 관리", "app.js#manageTcs"],
  "modal.column-rename": ["컬럼 이름 변경 확인", "app.js#renameColumnInput"],
  "rows.cell.value": ["셀 텍스트 입력", "app.js#editCell"],
  "rows.menu.edit": ["셀 편집 메뉴", "app.js#openRowMenu"],
  "sidebar.toggle": ["좌측 사이드바 접기·펼치기", "app.js#sidebar-toggle"],
  "inspector.control": ["독립 UI 검사 버튼", "inspector.js"],
  "header.origin": ["현재 TC 파일과 작업 출처", "app.js#renderWorkOrigin"],
  "footer.sheets": ["하단 시트 바", "app.js#renderSourceList"],
  "footer.sheets.item": ["시트 전환", "app.js#renderSourceList"],
  "view.header.rows": ["행 검색·새 TC·개수", "index.html"],
  "app.header": ["상단 헤더", "index.html"],
  "header.actions": ["헤더 동작 버튼 묶음", "index.html"],
  "header.save": ["저장 버튼(스냅샷)", "index.html · app.js#saveModal"],
  "header.import": ["불러오기 버튼", "index.html · app.js#importFiles"],
  "header.export": ["내보내기 버튼", "index.html · app.js#exportModal"],
  "footer": ["푸터", "index.html"],
  "footer.status": ["상태 메시지", "app.js#say"],
  "footer.dirty": ["저장 안 된 변경 표시(레드닷)", "app.js#renderDirty"],
  "footer.info": ["현재 Suite 정보", "app.js#renderFooter"],
  "rows.menu": ["행 우클릭 메뉴", "app.js#openRowMenu"],
  "detail.close": ["상세 닫기 버튼", "app.js#renderDetail"],
  "modal.delete": ["TC 삭제 확인 모달", "app.js#confirmDelete"],
  "modal.new-tc": ["새 TC 모달", "app.js#newTcModal"],
  "modal.import": ["JSON 불러오기 확인 모달", "app.js#importFiles"],
  "modal.export": ["내보내기 모달", "app.js#exportModal"],
  "modal.save": ["저장 모달", "app.js#saveModal"],
  "modal.save.list": ["저장 기록 목록", "app.js#saveModal"],
  "modal.snapshot-diff": ["저장 기록 비교 모달", "app.js#compareModal"],
  "modal.snapshot-restore": ["되돌리기 확인 모달", "app.js#restoreModal"],
  "modal.snapshot-delete": ["저장 기록 삭제 모달", "app.js#removeSnapshot"],
  "modal.export.sheet": ["현재 시트에 반영 선택", "app.js#exportModal"],
  "modal.export.zip": ["ZIP 다운로드 선택", "app.js#downloadZip"],
  "sidebar.left": ["좌측 사이드바", "index.html"],
  "sidebar.views": ["화면 전환", "index.html · app.js#showView"],
  "sidebar.views.rows": ["행 화면 버튼", "index.html"],
  "sidebar.views.preview": ["Preview 화면 버튼", "index.html"],
  "sidebar.views.sources": ["Suite·시트 화면 버튼", "index.html"],
  "sidebar.sources": ["Suite 목록", "app.js#renderSourceList"],
  "sidebar.sources.item": ["Suite 항목", "app.js#renderSourceList"],
  "view.rows": ["행 화면", "index.html · app.js#renderRows"],
  "rows.filter": ["행 검색 입력칸", "index.html · app.js#renderRows"],
  "rows.new": ["새 TC 버튼", "index.html · app.js(new-tc)"],
  "rows.count": ["행 개수 표시", "app.js#renderRows"],
  "rows.table": ["TC 표", "app.js#renderRows"],
  "rows.issues": ["행 주의 목록", "app.js#renderRows"],
  "view.header": ["화면 헤더(화면 이름·화면별 조작)", "index.html · app.js#renderViewHeader"],
  "view.header.title": ["화면 헤더 제목", "app.js#renderViewHeader"],
  "view.header.actions": ["화면 헤더 조작 묶음", "app.js#renderViewHeader"],
  "view.header.columns": ["열 표시 버튼(숨김)", "app.js#openColumnsMenu → POST /api/sources/:i/view/hidden"],
  "view.header.columns.menu": ["열 표시 메뉴", "app.js#openColumnsMenu"],
  "modal.hide-column": ["값 있는 열 숨기기 확인 모달", "app.js#confirmHide"],
  "sidebar.views.health": ["Health 화면 버튼", "index.html · app.js#showView"],
  "view.health": ["Health 화면", "index.html · app.js#renderHealth"],
  "health.filter": ["Health 상태 필터", "index.html · app.js#renderHealth"],
  "health.note": ["Health 판정 기준 안내", "app.js#renderHealth"],
  "health.summary": ["Health 상태별 개수", "app.js#renderHealth"],
  "health.table": ["Health 목록", "app.js#renderHealth · src/health.ts"],
  "detail.health": ["상세 Health 진단 사유", "app.js#renderDetail · src/health.ts"],
  "sidebar.views.coverage": ["Coverage 화면 버튼", "index.html · app.js#showView"],
  "view.coverage": ["Coverage 화면", "index.html · app.js#renderCoverage"],
  "coverage.axisA": ["Coverage 세로 축 선택", "index.html · app.js#covAxes"],
  "coverage.axisB": ["Coverage 가로 축 선택", "index.html · app.js#covAxes"],
  "coverage.summary": ["Coverage 분류 요약", "app.js#renderCoverage"],
  "coverage.table": ["Coverage 교차표", "app.js#renderCoverage · src/coverage.ts"],
  "coverage.cell": ["Coverage 칸 상세", "app.js#renderCovCell"],
  "coverage.reason": ["적용 대상 아님 이유 입력", "app.js#renderCovCell"],
  "coverage.mark": ["적용 대상 아님 지정 버튼", "app.js#renderCovCell → POST /api/coverage/not-applicable"],
  "coverage.unmark": ["적용 대상 아님 해제 버튼", "app.js#renderCovCell → POST /api/coverage/not-applicable"],
  "coverage.issues": ["Coverage 주의 목록", "app.js#renderCoverage"],
  "sidebar.views.rules": ["규칙 영향 화면 버튼", "index.html · app.js#showView"],
  "view.rules": ["규칙 영향 화면", "index.html · app.js#renderRulesView"],
  "rules.preview": ["규칙 탭 Preview 버튼", "app.js#rulesPreview → POST /api/rules/preview"],
  "rules.apply": ["규칙 적용 버튼", "app.js#rulesApply → POST /api/rules/apply"],
  "rules.note": ["규칙 영향 안내", "index.html"],
  "rules.sync": ["규칙 탭 Preview 결과", "app.js#rulesPreview"],
  "rules.summary": ["영향 상태 요약", "app.js#renderRulesView · src/rules.ts#impactOf"],
  "rules.pending": ["분류할 규칙 변경 표", "app.js#renderRulesView"],
  "rules.classify.meaning": ["의미 변경 분류 버튼", "app.js#renderRulesView → POST /api/rules/classify"],
  "rules.classify.wording": ["표현만 수정 분류 버튼", "app.js#renderRulesView → POST /api/rules/classify"],
  "rules.impact": ["Suite TC 영향 표", "app.js#renderRulesView"],
  "rules.review": ["변경 없음 확인 버튼", "app.js#renderRulesView → POST /api/sources/:i/tcs/:id/review"],
  "rules.link": ["연결 후보 버튼", "app.js#renderRulesView → POST /api/sources/:i/tcs/:id/link · src/rules.ts#linkCandidates"],
  "rules.table": ["규칙 목록 표", "app.js#renderRulesView"],
  "rules.issues": ["규칙 주의 목록", "app.js#renderRulesView"],
  "sidebar.views.proposals": ["수정안 화면 버튼", "index.html · app.js#showView"],
  "view.proposals": ["수정안 화면", "index.html · app.js#renderProposals"],
  "proposals.filter": ["수정안 거르기(열린 것/전체)", "index.html · app.js#renderProposals"],
  "proposals.note": ["수정안 안내", "index.html"],
  "proposals.summary": ["수정안 상태 요약", "app.js#renderProposals"],
  "proposals.list": ["수정안 목록", "app.js#renderProposals"],
  "proposals.item": ["수정안 하나", "app.js#proposalCard · src/proposals.ts"],
  "proposals.after": ["승인 전 After 수정 칸", "app.js#proposalCard"],
  "proposals.reviewNote": ["검토 메모 입력", "app.js#proposalCard"],
  "proposals.approve": ["수정안 승인(반영) 버튼", "app.js#proposalCard → POST /api/sources/:i/proposals/:id/approve"],
  "proposals.reject": ["수정안 거절 버튼", "app.js#proposalCard → POST /api/sources/:i/proposals/:id/reject"],
  "proposals.issues": ["수정안 주의 목록", "app.js#renderProposals"],
  "view.preview": ["Preview 화면", "index.html · app.js#renderPreview"],
  "preview.run": ["시트 읽고 Preview 버튼", "index.html · app.js(run-preview)"],
  "preview.apply": ["적용 버튼", "index.html · app.js(apply)"],
  "preview.result": ["Preview 결과", "app.js#renderPreview"],
  "view.sources": ["Suite·시트 화면", "app.js#renderSources"],
  "sidebar.right": ["우측 사이드바(TC 상세)", "index.html · app.js#renderDetail"],
  "detail.tab.json": ["상세 JSON 탭", "app.js#renderDetail"],
  "detail.tab.view": ["상세 펼친 보기 탭", "app.js#renderDetail"],
  "detail.tab.edit": ["상세 편집 탭", "app.js#renderDetail"],
  "detail.tab.history": ["상세 이력 탭", "app.js#renderDetail"],
  "sidebar.help": ["도움말 버튼(?)", "help.js#mountHelp"],
  "sidebar.help.panel": ["구조 도움말 창", "help.js#HELP"],
  "tools": ["도구 위젯", "app.js#TOOLS"],
  "tools.source-prev": ["이전 Suite 이동 도구", "app.js#TOOLS"],
  "tools.source-next": ["다음 Suite 이동 도구", "app.js#TOOLS"],
};

const BLOCKED = ["click", "dblclick", "input", "change", "submit", "contextmenu", "copy", "cut", "paste"];
// Elements worth pointing at on their own even without a registered ID.
const PICKABLE = "button, a, input, select, textarea, label, th, td, li, h3, summary, .card, .banner, .chip, .badge";
const inside = (el) => el instanceof Element && el.closest("[data-dev-inspector]");

let enabled = false;
let hovered = null;
let notice = "";

const slot = document.getElementById("inspector-slot");
const toggle = document.createElement("button");
toggle.type = "button";
toggle.className = "insp-toggle";
toggle.dataset.devInspector = "toggle";
toggle.setAttribute("aria-pressed", "false");
toggle.title = "UI 검사 (Ctrl+Alt+I) · DEV";
slot.append(toggle);

const highlight = document.createElement("div");
highlight.className = "insp-highlight";
highlight.dataset.devInspector = "highlight";
const tag = document.createElement("span");
highlight.append(tag);

const panel = document.createElement("section");
panel.className = "insp-panel";
panel.dataset.devInspector = "panel";
panel.setAttribute("aria-label", "개발용 UI 검사");

function el(tagName, attrs = {}, text) {
  const e = document.createElement(tagName);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

const KIND = { button: "버튼", a: "링크", input: "입력칸", select: "선택 목록", textarea: "입력칸", label: "입력 항목", th: "열 머리글", td: "칸", li: "목록 항목", h3: "제목", summary: "펼치기" };

function shortText(e) {
  const raw = e.getAttribute("aria-label") || e.textContent?.trim() || e.getAttribute("placeholder") || e.getAttribute("title") || "";
  const s = raw.replace(/\s+/g, " ").trim();
  return s.length > 20 ? s.slice(0, 20) + "…" : s;
}

// Derived ID segment for an unregistered element: its DOM id, else tag + short text, else tag + position.
function segment(e, area) {
  const t = e.tagName.toLowerCase();
  if (e.id) return `${t}#${e.id}`;
  if (t === "td") {
    // Name a table cell by its column header; the row is given by data-ui-instance (TC ID) when present.
    const head = e.closest("table")?.querySelector("thead tr")?.children[e.cellIndex];
    if (head) return `td[${shortText(head)}]`;
  }
  const text = shortText(e);
  if (text && ["button", "a", "th", "label", "h3", "summary"].includes(t)) return `${t}[${text}]`;
  const parts = [];
  for (let cur = e; cur && cur !== area && parts.length < 3; cur = cur.parentElement) {
    const same = cur.parentElement ? [...cur.parentElement.children].filter((c) => c.tagName === cur.tagName) : [];
    parts.unshift(same.length > 1 ? `${cur.tagName.toLowerCase()}:${same.indexOf(cur) + 1}` : cur.tagName.toLowerCase());
  }
  return parts.join(">");
}

function identify(target) {
  if (!(target instanceof Element) || inside(target)) return null;
  const area = target.closest("[data-ui-id]");
  if (!area) return null;
  const instance = target.closest("[data-ui-instance]")?.getAttribute("data-ui-instance") ?? null;
  const pick = target.closest(PICKABLE);
  if (pick && pick !== area && area.contains(pick) && !pick.hasAttribute("data-ui-id")) {
    const kind = KIND[pick.tagName.toLowerCase()] ?? "영역";
    const text = shortText(pick);
    return { element: pick, id: `${area.getAttribute("data-ui-id")}/${segment(pick, area)}`, name: `${kind}${text ? ` '${text}'` : ""}`, registered: false, instance };
  }
  const id = area.getAttribute("data-ui-id");
  const known = UI_NAMES[id];
  return { element: area, id, name: known?.[0] ?? "(이름 표에 없음)", registered: Boolean(known), instance };
}

const copyText = (t) => (t.instance ? `${t.id} @${t.instance}` : t.id);

function render() {
  toggle.textContent = `UI 검사 ${enabled ? "ON" : "OFF"}`;
  toggle.setAttribute("aria-pressed", String(enabled));
  toggle.classList.toggle("on", enabled);
  document.body.toggleAttribute("data-inspecting", enabled); // other widgets (help) stay quiet while inspecting
  if (!enabled) {
    highlight.remove();
    panel.remove();
    return;
  }
  const active = hovered;
  if (active && active.element.isConnected) {
    const r = active.element.getBoundingClientRect();
    Object.assign(highlight.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` });
    tag.textContent = active.registered ? active.name : `미등록 · ${active.name}`;
    highlight.classList.toggle("unregistered", !active.registered);
    document.body.append(highlight);
  } else highlight.remove();

  const close = el("button", { type: "button", "aria-label": "UI 검사 닫기" }, "×");
  close.addEventListener("click", off);
  const header = el("header", {});
  header.append(el("strong", {}, "UI Inspector · DEV"), close);
  const kids = [header];
  if (active) {
    const r = active.element.getBoundingClientRect();
    kids.push(
      el("h2", {}, active.name),
      el("code", {}, copyText(active)),
      el("small", {}, `${active.registered ? "등록된 ID" : "미등록: 구역 ID/요소 (inspector.js 표에 추가하면 고정)"} · ${active.element.tagName.toLowerCase()} · ${Math.round(r.width)} × ${Math.round(r.height)} px`),
    );
  } else kids.push(el("p", {}, "UI를 가리키세요."));
  kids.push(el("p", { role: "status", class: "insp-hint" }, notice || "클릭하면 ID 복사 · 실제 기능은 실행되지 않음 · Ctrl+Alt+I 전환 · Esc 닫기"));
  panel.replaceChildren(...kids);
  if (!panel.isConnected) document.body.append(panel);
}

async function copy(target) {
  const text = copyText(target);
  try {
    await navigator.clipboard.writeText(text);
    notice = `복사함: ${text}`;
  } catch {
    notice = `자동 복사가 막힘. 직접 복사: ${text}`;
  }
  render();
}

function on() {
  enabled = true;
  hovered = null;
  notice = "";
  render();
}
function off() {
  enabled = false;
  hovered = null;
  notice = "";
  render();
}

toggle.addEventListener("click", () => (enabled ? off() : on()));

window.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.altKey && e.code === "KeyI") {
    e.preventDefault();
    e.stopImmediatePropagation();
    enabled ? off() : on();
  } else if (enabled && e.key === "Escape") {
    e.preventDefault();
    e.stopImmediatePropagation();
    off();
  } else if (enabled && !inside(e.target)) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
}, true);

window.addEventListener("pointermove", (e) => {
  if (!enabled) return;
  const next = identify(e.target);
  if (next?.element !== hovered?.element || next?.instance !== hovered?.instance) {
    hovered = next;
    notice = "";
    render();
  }
}, true);

window.addEventListener("pointerdown", (e) => {
  if (!enabled || inside(e.target)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const target = identify(e.target);
  hovered = target;
  if (target) copy(target);
  else render();
}, true);

for (const type of BLOCKED) {
  window.addEventListener(type, (e) => {
    if (enabled && !inside(e.target)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
}

for (const type of ["scroll", "resize"]) window.addEventListener(type, () => enabled && render(), true);

render();
