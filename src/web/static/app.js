// tc-to-json local workbench. Plain ES module, no build. All sheet/JSON text goes in via textContent.
import { mountHelp } from "/help.js";

const TOKEN = document.querySelector('meta[name="tc2j-token"]').content;
const workOrigins = new Map(); // Current browser session only; never claim an import replaces the whole Suite.
let cellEdit = null;

const S = {
  state: null,
  source: 0,
  tcs: [],
  issues: [],
  selected: null,
  selectedColumn: null,
  selectedCell: null,
  tab: "json",
  preview: new Map(), // source index -> preview response
  stale: new Set(), // source indexes whose preview no longer matches local JSON
  health: null, // {sheetRead, cedNotes} for the loaded Suite
  cov: { a: "", b: "", data: null, cell: null }, // Coverage view: axes, last result, picked [a, b]
  view: "rows", // current view name
  display: { hiddenColumns: [] }, // this Suite's view.json (dashboard display only)
};

// TestCase Health (src/health.ts): state of the TC itself, not the product's Pass/Fail.
const HEALTH_ORDER = ["DEPRECATED", "BROKEN", "CONFLICTED", "STALE", "UNVERIFIED", "VALID"];
const HEALTH_LABEL = { DEPRECATED: "폐기", BROKEN: "깨짐", CONFLICTED: "충돌", STALE: "재검토", UNVERIFIED: "확인 전", VALID: "문제 없음" };
function healthBadge(health) {
  if (!health) return null;
  return h("span", { class: `hl hl-${health.state}`, title: health.reasons.map((r) => `[${r.state}] ${r.detail}`).join("\n") || "진단 사유 없음" }, `${health.state} · ${HEALTH_LABEL[health.state]}`);
}

// ---------- helpers ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const kid of kids.flat(Infinity)) if (kid !== undefined && kid !== null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}
const $ = (id) => document.getElementById(id);
// replaceChildren that, like h(), flattens arrays and skips null/false.
function fill(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== undefined && k !== null && k !== false));
}

async function api(method, path, body, confirmation) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { "x-tc2j-token": TOKEN, ...(body ? { "content-type": "application/json" } : {}), ...(confirmation ? { "x-tc2j-protected-confirm": confirmation } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({ error: `응답을 읽지 못함 (${res.status})` }));
  if (res.status === 428 && data.protectedConfirmation && !confirmation) {
    const accepted = await new Promise((resolve) => {
      const close = openModal({ id: "protected-save", title: "보호 시트 JSON 저장 확인", body: h("p", {}, "수정은 가능하지만 권장하지 않습니다. 저장할까요?"),
        actions: [{ label: "취소", run: () => { resolve(false); } }, { label: "이번 수정 저장", kind: "danger", run: () => { resolve(true); } }] });
      const wrapped = () => { resolve(false); close(); };
      MODAL.close = wrapped;
      // Closing through the dialog's X or backdrop must also settle the pending save.
      const dialog = document.querySelector('[data-ui-id="modal.protected-save"]');
      const observer = new MutationObserver(() => { if (!dialog.isConnected) { resolve(false); observer.disconnect(); } });
      observer.observe($("modal-root"), { childList: true });
    });
    if (!accepted) throw new Error("보호 시트 JSON 저장을 취소했습니다.");
    return api(method, path, body, data.protectedConfirmation);
  }
  if (!res.ok) throw new Error(data.error ?? `오류 ${res.status}`);
  return data;
}

function say(text, kind = "") {
  const el = $("status");
  el.textContent = text;
  el.className = `status ${kind}`;
}

async function guard(label, fn) {
  try {
    say(`${label}…`);
    const note = await fn();
    say(typeof note === "string" ? `${label} 완료: ${note}` : `${label} 완료`, "ok");
  } catch (e) {
    say(`${label} 실패: ${e.message}`, "err");
  }
}

const src = () => `/sources/${S.source}`;
const enc = encodeURIComponent;

// Sheet order when a preview has read the header, then config columns, then keys other TCs use.
function columnsFor(tcs) {
  const cols = [...new Set([...(S.preview.get(S.source)?.headers ?? []), ...S.state.columns])];
  for (const tc of tcs) for (const k of Object.keys(tc.fields)) if (!cols.includes(k)) cols.push(k);
  return cols;
}

function markStale() {
  if (S.preview.has(S.source)) S.stale.add(S.source);
  renderPreview();
}

// ---------- views ----------
const VIEW_NAMES = { rows: "행", health: "Health", preview: "Preview", coverage: "Coverage", rules: "규칙 영향", proposals: "수정안", sources: "Suite·시트" };

function showView(name) {
  if (cellEdit) return;
  S.view = name;
  for (const b of document.querySelectorAll("#views button")) b.classList.toggle("on", b.dataset.view === name);
  for (const v of document.querySelectorAll(".view")) v.classList.toggle("on", v.id === `view-${name}`);
  renderViewHeader();
  if (name === "sources") renderSources();
  if (name === "preview") renderPreview();
  if (name === "health") renderHealth();
  if (name === "coverage") guard("Coverage", loadCoverage);
  if (name === "rules") guard("규칙 영향", loadRulesView);
  if (name === "proposals") guard("수정안", loadProposals);
}

// ---------- view header (between app.header and the view) ----------
// Title of the current view and Suite on the left, controls for that view on the right.
function renderViewHeader() {
  $("rows-toolbar").hidden = S.view !== "rows";
  $("view-name").textContent = VIEW_NAMES[S.view] ?? S.view;
  const s = S.state?.sources[S.source];
  $("view-suite").textContent = s && S.view !== "sources" ? ` · Suite ${s.label}` : "";
  const hidden = hiddenColumns();
  fill($("view-actions"),
    S.view === "rows" ? h("button", {
      type: "button",
      id: "columns-btn",
      "data-ui-id": "view.header.columns",
      title: "이 Suite에서 표에 보일 열을 고릅니다. 대시보드 표시만 바뀌고 JSON·시트는 그대로입니다.",
      onclick: (e) => openColumnsMenu(e.currentTarget),
    }, `열/행 표시${hidden.length || hiddenTargets("rows").length ? ` · 숨김 ${hidden.length}열/${hiddenTargets("rows").length}행` : ""}`) : null,
  );
}

// Hidden columns that the table would otherwise show (a stale name in view.json is ignored).
function hiddenColumns() {
  if (!S.state) return [];
  const cols = columnsFor(S.tcs);
  return hiddenTargets("columns").filter((c) => cols.includes(c));
}

function hiddenTargets(axis) {
  return [...new Set([...(axis === "columns" ? S.display.hiddenColumns : S.display.hiddenRows ?? []), ...(S.display.hiddenRanges ?? []).filter((r) => r.axis === axis).flatMap((r) => r.targets)])];
}

async function openColumnsMenu(preserved) {
  closeMenu();
  try {
    const data = await api("GET", `${src()}/view/ranges`);
    S.display = data.view;
    const panel = (axis, label, values) => {
      const from = h("input", { type: "number", min: 1, max: values.length, value: 1, "aria-label": `${label} 시작` });
      const to = h("input", { type: "number", min: 1, max: values.length, value: 1, "aria-label": `${label} 끝` });
      const error = h("p", { class: "warn", role: "alert" });
      let updating = false;
      const update = async (method, path, body) => {
        if (updating) return;
        updating = true;
        try {
          const rows = document.querySelector('[data-ui-id="display.rows"]');
          const keep = { open: rows?.querySelector("details")?.open, scroll: rows?.scrollTop ?? 0 };
          S.display = await api(method, path, body); renderRows(); renderViewHeader(); await openColumnsMenu(keep);
        } catch (e) { error.textContent = e.message; }
        finally { updating = false; }
      };
      if (axis === "columns") {
        const hidden = new Set(hiddenTargets("columns"));
        return h("section", { class: "range-panel", "data-ui-id": "display.columns" }, h("h3", {}, "Column"),
          h("p", { class: "muted" }, "체크한 열을 표시합니다. ID 열은 항상 표시합니다."), error,
          h("div", { class: "column-checklist" }, values.map((column) => h("label", { class: "col-item", "data-ui-instance": column },
            h("input", { type: "checkbox", checked: !hidden.has(column), disabled: column === S.state.idColumn, onchange: async (e) => {
              const input = e.target, hide = !input.checked;
              input.disabled = true;
              try {
                S.display = await api("POST", `${src()}/view/hidden`, { column, hidden: hide });
                renderRows(); renderViewHeader(); error.textContent = "";
              } catch (e) { error.textContent = e.message; }
              finally { input.checked = !hiddenTargets("columns").includes(column); input.disabled = column === S.state.idColumn; }
            } }),
            h("span", { class: "col-name", title: column }, column)))));
      }
      const manual = axis === "columns" ? S.display.hiddenColumns : S.display.hiddenRows ?? [];
      return h("section", { class: "range-panel", "data-ui-id": `display.${axis}` }, h("h3", {}, label),
        h("div", { class: "toolbar" }, from, "~", to),
        h("button", { disabled: !values.length, onclick: () => update("POST", `${src()}/view/ranges`, { axis, from: Number(from.value), to: Number(to.value), layoutId: data.layoutId }) }, "숨김 범위 등록"),
        error, h("p", { class: "muted" }, "전체 목록의 1부터 시작하는 번호입니다. 등록한 이름·ID를 고정하며 원본은 유지합니다. ID 열은 숨길 수 없습니다."),
        h("div", { class: "range-records" }, (S.display.hiddenRanges ?? []).filter((r) => r.axis === axis).map((r) => h("div", { class: "range-record", "data-ui-instance": r.id },
          h("span", { title: r.targets.join(", ") }, `${r.from} ~ ${r.to}행 숨김 · ${r.targets.length}개`),
          h("button", { onclick: () => update("DELETE", `${src()}/view/ranges/${enc(r.id)}`) }, "등록 해제")))),
        manual.length ? h("div", { class: "manual-hidden" }, h("h3", {}, "개별 숨김"), manual.map((name) => h("div", { class: "range-record" }, h("span", {}, name),
          h("button", { onclick: () => update("POST", `${src()}/view/${axis === "columns" ? "hidden" : "rows"}`, { ...(axis === "columns" ? { column: name } : { id: name }), hidden: false }) }, "다시 표시")))) : null,
        h("details", {}, h("summary", {}, `번호 목록 · ${values.length}개`), h("pre", { class: "code range-number-list", tabindex: 0, "aria-label": "행 번호 목록" }, values.map((v, i) => `${i + 1}. ${v}`).join("\n"))));
    };
    openModal({ id: "display", title: "열/행 표시", body: h("div", { class: "display-split" }, panel("columns", "Column", data.columns), panel("rows", "Row", data.rows)), actions: [{ label: "닫기" }] });
    if (preserved) {
      const rows = document.querySelector('[data-ui-id="display.rows"]');
      rows.querySelector("details").open = Boolean(preserved.open);
      rows.scrollTop = preserved.scroll;
    }
  } catch (e) { say(e.message, "err"); }
}

function confirmHide(column, n) {
  openModal({
    id: "hide-column",
    title: "열 숨기기",
    body: [
      h("p", {}, "Row에 값이 있는 상황입니다. 숨기겠습니까?"),
      h("p", { class: "muted" }, `"${column}" 열에 값이 있는 TC ${n}개. 숨겨도 값은 JSON·시트에 그대로 남고 동기화에도 쓰입니다. 표에서만 안 보이며, 상세의 JSON·편집에서는 보입니다.`),
    ],
    actions: [{ label: "취소" }, { label: "숨기기", kind: "primary", run: () => setColumnHidden(column, true) }],
  });
}

function setColumnHidden(column, hidden) {
  return guard(hidden ? `"${column}" 열 숨기기` : `"${column}" 열 보이기`, async () => {
    S.display = await api("POST", `${src()}/view/hidden`, { column, hidden });
    renderRows();
    renderViewHeader();
  });
}

async function showAllColumns() {
  await guard("모든 열 보이기", async () => {
    for (const c of [...S.display.hiddenColumns]) S.display = await api("POST", `${src()}/view/hidden`, { column: c, hidden: false });
    renderRows();
    renderViewHeader();
  });
}

// ---------- health ----------
function renderHealth() {
  if (!S.state) return;
  const hf = $("health-filter");
  const picked = hf.value;
  const count = (st) => S.tcs.filter((t) => t.health?.state === st).length;
  fill(hf, h("option", { value: "" }, `Health 전체 (${S.tcs.length})`),
    HEALTH_ORDER.map((st) => h("option", { value: st }, `${st} · ${HEALTH_LABEL[st]} (${count(st)})`)));
  hf.value = picked;
  $("health-note").textContent = S.health && !S.health.sheetRead
    ? "CONFLICTED(충돌)는 이 Suite를 Preview(시트 읽기)한 뒤에 판정합니다."
    : "CONFLICTED(충돌)는 마지막 Preview 기준입니다.";
  fill($("health-chips"), HEALTH_ORDER.map((st) => h("button", {
    type: "button",
    class: `hl hl-${st}${picked === st ? " picked" : ""}`,
    "data-ui-instance": st,
    title: picked === st ? "다시 누르면 전체" : `${HEALTH_LABEL[st]}만 보기`,
    onclick: () => { hf.value = picked === st ? "" : st; renderHealth(); },
  }, `${st} · ${HEALTH_LABEL[st]} ${count(st)}`)));
  const order = (t) => HEALTH_ORDER.indexOf(t.health?.state ?? "VALID");
  const tcs = S.tcs.filter((t) => !picked || t.health?.state === picked).sort((a, b) => order(a) - order(b) || a.id.localeCompare(b.id));
  fill($("health-table"),
    h("thead", {}, h("tr", {}, h("th", {}, "ID"), h("th", {}, "Health"), h("th", {}, "진단 사유"))),
    h("tbody", {}, tcs.length ? tcs.map((tc) => h("tr", {
      class: tc.id === S.selected ? "sel" : "",
      "data-ui-instance": tc.id,
      onclick: () => select(tc.id),
    },
      h("td", {}, tc.id),
      h("td", {}, healthBadge(tc.health)),
      h("td", {}, tc.health?.reasons.length ? h("ul", { class: "reasons" }, tc.health.reasons.map((r) => h("li", {}, h("b", {}, r.state), ` ${r.detail}`))) : h("span", { class: "muted" }, "사유 없음")),
    )) : h("tr", {}, h("td", { colspan: 3, class: "muted" }, "해당하는 TC가 없습니다."))),
  );
}

// ---------- coverage ----------
const COV_KIND = { covered: "적용 대상", gap: "누락 후보", "not-applicable": "적용 대상 아님" };
const covOn = () => $("view-coverage").classList.contains("on");

function covAxes() {
  const axes = S.state.axes;
  if (!axes.includes(S.cov.a)) S.cov.a = axes[0] ?? "";
  if (!axes.includes(S.cov.b) || S.cov.b === S.cov.a) S.cov.b = axes.find((x) => x !== S.cov.a) ?? "";
  for (const [id, cur] of [["cov-a", S.cov.a], ["cov-b", S.cov.b]]) {
    fill($(id), axes.map((x) => h("option", { value: x }, x)));
    $(id).value = cur;
  }
}

async function loadCoverage() {
  covAxes();
  if (S.state.axes.length < 2) {
    S.cov.data = null;
    fill($("cov-table"));
    $("cov-summary").textContent = "설정 axes에 축이 2개 이상 있어야 합니다.";
    fill($("cov-cell"));
    fill($("cov-issues"));
    return;
  }
  S.cov.data = await api("GET", `${src()}/coverage?a=${enc(S.cov.a)}&b=${enc(S.cov.b)}`);
  renderCoverage();
}

function renderCoverage() {
  const d = S.cov.data;
  if (!d) return;
  const cell = (a, b) => d.cells.find((c) => c.a === a && c.b === b);
  const n = (k) => d.cells.filter((c) => c.kind === k).length;
  $("cov-summary").textContent = `적용 대상 ${n("covered")} · 누락 후보 ${n("gap")} · 적용 대상 아님 ${n("not-applicable")}${d.deprecated.length ? ` · DEPRECATED ${d.deprecated.length}개 제외` : ""}`;
  if (S.cov.cell && !cell(...S.cov.cell)) S.cov.cell = null;
  fill($("cov-table"),
    h("thead", {}, h("tr", {}, h("th", {}, `${d.axisA} \\ ${d.axisB}`), d.valuesB.map((b) => h("th", {}, b)))),
    h("tbody", {}, d.valuesA.map((a) => h("tr", {}, h("th", {}, a), d.valuesB.map((b) => {
      const c = cell(a, b);
      const picked = S.cov.cell && S.cov.cell[0] === a && S.cov.cell[1] === b;
      return h("td", {
        class: `cov-${c.kind}${picked ? " sel" : ""}${c.kind === "covered" && c.notApplicable ? " cov-warn" : ""}`,
        "data-ui-instance": `${a}×${b}`,
        title: `${a} × ${b}: ${COV_KIND[c.kind]}`,
        onclick: () => { S.cov.cell = [a, b]; renderCoverage(); },
      }, c.kind === "not-applicable" ? "N/A" : String(c.tcs.length), c.deprecated.length ? h("span", { class: "muted" }, ` +폐기 ${c.deprecated.length}`) : null);
    })))),
  );
  renderCovCell();
  fill($("cov-issues"),
    d.missingAxis.length ? h("li", {}, `축 값 없는 TC: ${d.missingAxis.join(", ")}`) : null,
    d.unusedDeclarations.map((x) => h("li", {}, `'적용 대상 아님' ${x.axes.join("×")} ${x.cell.join("×")}: 그 값을 쓰는 TC가 이 Suite에 없음`)),
    d.issues.map((i) => h("li", {}, i)),
  );
}

function renderCovCell() {
  const box = $("cov-cell");
  const d = S.cov.data;
  const c = S.cov.cell && d.cells.find((x) => x.a === S.cov.cell[0] && x.b === S.cov.cell[1]);
  if (!c) return fill(box, h("p", { class: "muted" }, "칸을 누르면 TC 목록과 '적용 대상 아님' 지정이 나옵니다. 빈 칸은 확정된 결손이 아니라 누락 후보입니다."));
  const decl = (on, reason) => guard(on ? "적용 대상 아님 지정" : "지정 해제", async () => {
    await api("POST", "/coverage/not-applicable", { axes: [d.axisA, d.axisB], cell: [c.a, c.b], reason, on });
    await loadCoverage();
  });
  const reasonInput = h("input", { type: "text", placeholder: "이유 (선택)", "data-ui-id": "coverage.reason" });
  fill(box,
    h("div", {}, h("strong", {}, `${d.axisA}=${c.a} × ${d.axisB}=${c.b}`), " ", h("span", { class: `badge cov-badge-${c.kind}` }, COV_KIND[c.kind])),
    c.tcs.length ? h("div", { class: "cov-tcs" }, "TC: ", c.tcs.map((id) => h("button", { type: "button", class: "link", onclick: () => { showView("rows"); select(id); } }, id))) : null,
    c.deprecated.length ? h("div", { class: "muted" }, `DEPRECATED(세지 않음): ${c.deprecated.join(", ")}`) : null,
    c.notApplicable ? h("div", {}, `적용 대상 아님${c.notApplicable.reason ? `: ${c.notApplicable.reason}` : ""} `, h("button", { type: "button", "data-ui-id": "coverage.unmark", onclick: () => decl(false, "") }, "지정 해제")) : null,
    c.kind === "covered" && c.notApplicable ? h("div", { class: "warn" }, "TC가 있는데 '적용 대상 아님'으로 지정돼 있습니다. 지정을 해제하거나 TC를 확인하세요.") : null,
    c.kind === "gap" ? h("div", { class: "cov-mark" }, reasonInput, h("button", { type: "button", "data-ui-id": "coverage.mark", onclick: () => decl(true, reasonInput.value.trim()) }, "적용 대상 아님으로 지정")) : null,
  );
}

// ---------- rules and impact (src/rules.ts) ----------
// Rule versions are rule-row revisions. Only changes a person calls "meaning" (and deleted rules)
// send linked TCs back for review; unclassified changes hold the decision.
const IMPACT_ORDER = ["broken", "review", "pending", "unlinked", "ok", "deprecated"];
const IMPACT_LABEL = { broken: "연결 오류", review: "다시 볼 TC", pending: "분류 대기", unlinked: "연결 없음", ok: "최신", deprecated: "폐기" };
const CHANGE_LABEL = { meaning: "의미 변경", wording: "표현만 수정" };

function changeText(c) {
  return `r${c.rev} ${c.type === "deleted" ? "삭제" : c.kind ? CHANGE_LABEL[c.kind] : "분류 필요"}`;
}

function linkLine(l) {
  if (l.state === "missing") return `규칙 "${l.rule}" 없음`;
  if (l.state === "ahead") return `${l.rule}: 검토 r${l.reviewed} > 현재 r${l.current}`;
  if (l.state === "unsynced") return `${l.rule}: 아직 버전 없음`;
  if (l.state === "current") return l.reviewed === l.current ? `${l.rule} r${l.current} 검토됨` : `${l.rule} r${l.reviewed} 검토됨(현재 r${l.current}, 내용 변경 없음)`;
  return `${l.rule} r${l.reviewed}→r${l.current}: ${l.changes.map(changeText).join(", ")}`;
}

async function loadRulesView() {
  if (!S.state.rules) {
    S.rules = null;
    fill($("rules-chips"), h("p", { class: "muted" }, '설정에 규칙 탭이 없습니다. 설정 파일에 {"rules": {"sheet": "규칙"}}를 추가하고 Suite·시트 화면의 "탭·헤더 준비"로 탭을 만드세요.'));
    for (const id of ["rules-pending", "rules-impact", "rules-table", "rules-issues", "rules-sync"]) fill($(id));
    $("rules-preview").disabled = true;
    return;
  }
  $("rules-preview").disabled = false;
  S.rules = await api("GET", `${src()}/impact`);
  renderRulesView();
}

function renderRulesView() {
  const d = S.rules;
  if (!d) return;
  const count = (st) => d.impacts.filter((i) => i.state === st).length;
  fill($("rules-chips"), IMPACT_ORDER.map((st) => h("span", { class: `chip ${count(st) ? `imp-${st}` : "dim"}` }, `${IMPACT_LABEL[st]} ${count(st)}`)));

  const classifyBtn = (c, kind) => h("button", {
    type: "button",
    "data-ui-id": `rules.classify.${kind}`,
    onclick: () => guard(`${c.rule} r${c.rev} ${CHANGE_LABEL[kind]}`, async () => {
      await api("POST", "/rules/classify", { rule: c.rule, rev: c.rev, kind });
      await loadTcs();
    }),
  }, CHANGE_LABEL[kind]);
  fill($("rules-pending"),
    d.pending.length ? h("h3", {}, `분류할 규칙 변경 ${d.pending.length}`) : null,
    d.pending.length ? h("table", { class: "grid diff" },
      h("thead", {}, h("tr", {}, h("th", {}, "규칙"), h("th", {}, "버전"), h("th", {}, "이전 내용"), h("th", {}, "새 내용"), h("th", {}, "분류"))),
      h("tbody", {}, d.pending.map((c) => h("tr", { "data-ui-instance": `${c.rule}/r${c.rev}` },
        h("td", {}, c.rule), h("td", {}, `r${c.rev}`),
        h("td", { class: "before" }, d.contentColumns.map((k) => c.before[k] ?? "").join(" / ")),
        h("td", { class: "after" }, d.contentColumns.map((k) => c.after[k] ?? "").join(" / ")),
        h("td", {}, classifyBtn(c, "meaning"), " ", classifyBtn(c, "wording")),
      ))),
    ) : null,
  );

  const order = (i) => IMPACT_ORDER.indexOf(i.state);
  const candidates = (name) => d.candidates.filter((c) => c.tc === name);
  const act = (label, path, body) => guard(label, async () => {
    await api("POST", path, body);
    markStale();
    await loadTcs();
  });
  fill($("rules-impact"),
    h("thead", {}, h("tr", {}, h("th", {}, "ID"), h("th", {}, "영향"), h("th", {}, "연결된 규칙"), h("th", {}, "조치"))),
    h("tbody", {}, [...d.impacts].sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name)).map((i) => h("tr", { "data-ui-instance": i.name },
      h("td", {}, h("button", { type: "button", class: "link", onclick: () => select(i.name) }, i.name)),
      h("td", {}, h("span", { class: `badge imp-${i.state}` }, IMPACT_LABEL[i.state])),
      h("td", {}, i.errors.length || i.links.length ? h("ul", { class: "reasons" }, i.errors.map((e) => h("li", {}, e)), i.links.map((l) => h("li", {}, linkLine(l), " ",
        h("button", { type: "button", class: "link muted", title: "이 연결을 맥락 requirements에서 지움", onclick: () => act(`${i.name} ↛ ${l.rule} 연결 해제`, `${src()}/tcs/${enc(i.name)}/link`, { rule: l.rule, on: false }) }, "해제")))) : h("span", { class: "muted" }, "없음")),
      h("td", {},
        i.state === "review" || i.state === "pending" ? h("button", {
          type: "button",
          "data-ui-id": "rules.review",
          title: "TC를 바꿀 필요가 없음을 확인: 검토 버전을 현재 버전으로 올립니다(맥락 변경 → 다음 sync에서 TC Revision이 오름). TC를 고쳤다면 고친 뒤 누르세요.",
          onclick: () => act(`${i.name} 변경 없음 확인`, `${src()}/tcs/${enc(i.name)}/review`, {}),
        }, "변경 없음 확인") : null,
        i.state !== "deprecated" ? candidates(i.name).map((c) => h("button", {
          type: "button",
          class: "cand",
          "data-ui-id": "rules.link",
          title: `키워드 일치 ${c.score.toFixed(2)}: ${c.shared.slice(0, 10).join(" ")}\n누르면 현재 버전으로 연결(함께 확인했다는 뜻)`,
          onclick: () => act(`${i.name} → ${c.rule} 연결`, `${src()}/tcs/${enc(i.name)}/link`, { rule: c.rule, on: true }),
        }, `+ ${c.rule} ${c.score.toFixed(2)}`)) : null,
      ),
    ))),
  );

  fill($("rules-table"),
    h("thead", {}, h("tr", {}, h("th", {}, "규칙"), h("th", {}, "버전"), h("th", {}, d.contentColumns.join(" / ")), h("th", {}, "내용 변경"))),
    h("tbody", {}, d.rules.map((r) => h("tr", { "data-ui-instance": r.id },
      h("td", {}, r.id), h("td", {}, r.rev ? `r${r.rev}${r.deleted ? " 삭제됨" : ""}` : "버전 없음"), h("td", {}, r.content),
      h("td", {}, r.changes.length ? r.changes.map(changeText).join(", ") : h("span", { class: "muted" }, "없음")),
    ))),
  );
  const weak = d.links.filter((l) => l.score < 0.15);
  fill($("rules-issues"),
    weak.map((l) => h("li", {}, `${l.tc} → ${l.rule} 연결의 키워드 일치가 낮음(${l.score.toFixed(2)}): 잘못 연결인지 확인`)),
    d.issues.map((x) => h("li", {}, x)),
  );
}

async function rulesPreview() {
  const p = await api("POST", "/rules/preview");
  S.rulesPreview = p;
  const c = p.counts;
  const nothing = c.sheetUpdate + c.sheetAdd + c.jsonWrite + c.jsonDelete === 0;
  const confirmNeeded = p.deletes.needsConfirm || p.clears.needsConfirm;
  $("rules-apply").disabled = nothing || p.blockers.length > 0 || confirmNeeded;
  fill($("rules-sync"),
    p.blockers.length ? h("div", { class: "banner err" }, h("strong", {}, "차단: "), p.blockers.join(" / ")) : null,
    confirmNeeded ? h("div", { class: "banner err" }, "대량 삭제·비우기 확인이 필요합니다: CLI sync --allow-deletes / --allow-clears로 반영하세요.") : null,
    h("div", { class: "chips" },
      chip("시트 수정", c.sheetUpdate, "st-update"), chip("시트 추가", c.sheetAdd, "st-add"), chip("JSON으로 들어옴", c.jsonWrite, "st-in"),
      chip("JSON 삭제", c.jsonDelete, "st-del"), chip("충돌", c.conflicts, "st-conflict"), chip("보류", c.held, "st-held")),
    nothing && !c.conflicts ? h("p", { class: "muted" }, `규칙 탭 "${p.sheet}"과 규칙 JSON이 같습니다.`) : null,
    p.incoming.map((i) => h("div", { class: "incoming" }, h("strong", {}, i.id), " ", i.kind === "delete" ? h("span", { class: "badge st-del" }, "규칙 탭에서 삭제됨") : diffTable(i.changes))),
    p.issues.length ? h("ul", { class: "issues" }, p.issues.map((x) => h("li", {}, x))) : null,
  );
  return nothing ? "바뀔 것 없음" : undefined;
}

async function rulesApply() {
  const p = S.rulesPreview;
  if (!p) return;
  $("rules-apply").disabled = true;
  const r = await api("POST", "/rules/apply", { planId: p.planId });
  S.rulesPreview = null;
  fill($("rules-sync"), h("p", { class: "muted" }, `규칙 반영 완료: 새 버전 ${r.revisions.length}개${r.pending ? `, 분류할 내용 변경 ${r.pending}건` : ""}`));
  await loadTcs();
}

// ---------- proposals (src/proposals.ts) ----------
// Reviewed whole: approve (After may be corrected first) writes local JSON; reject leaves it.
// "판단 보류" is work left for a person, never approvable.
const KIND_LABEL = { modify: "수정", add: "추가", deprecate: "폐기", "no-change": "변경 없음", undecided: "판단 보류" };
const AUTHOR_LABEL = { human: "사람", claude: "Claude", codex: "Codex" };

async function loadProposals() {
  S.proposals = await api("GET", `${src()}/proposals`);
  renderProposals();
}

function proposalState(p) {
  if (p.status === "applied") return ["applied", `적용됨 · ${p.review.by} · ${p.review.at}`];
  if (p.status === "rejected") return ["rejected", `거절됨 · ${p.review.by} · ${p.review.at}`];
  if (p.kind === "undecided") return ["undecided", "판단 보류 (남은 일)"];
  if (p.blockers.length) return ["blocked", "적용 불가"];
  return ["ready", "검토 대기"];
}

function renderProposals() {
  const d = S.proposals;
  if (!d) return;
  const all = $("prop-filter").value === "all";
  const states = d.proposals.map((p) => proposalState(p)[0]);
  const n = (s) => states.filter((x) => x === s).length;
  fill($("prop-chips"),
    chip("검토 대기", n("ready"), "st-update"), chip("적용 불가", n("blocked"), "st-conflict"), chip("판단 보류", n("undecided"), "st-held"),
    chip("적용됨", n("applied"), "st-add"), chip("거절됨", n("rejected"), "st-del"));
  const shown = d.proposals.filter((p) => all || p.status === "open");
  fill($("prop-list"), shown.length ? shown.map(proposalCard) : h("p", { class: "muted" }, all ? "수정안이 없습니다. CLI propose <초안.json> --apply로 만듭니다." : "열린 수정안이 없습니다."));
  fill($("prop-issues"), d.issues.map((x) => h("li", {}, x)));
}

function proposalCard(p) {
  const [state, label] = proposalState(p);
  const editable = state === "ready";
  const inputs = new Map();
  const note = h("input", { type: "text", placeholder: "메모 (선택)", "data-ui-id": "proposals.reviewNote" });
  const decide = (action) => guard(`${p.tc} 수정안 ${action === "approve" ? "승인" : "거절"}`, async () => {
    const edits = {};
    for (const [field, el] of inputs) {
      const c = p.changes.find((x) => x.field === field);
      if (el.value !== c.after) edits[field] = el.value;
    }
    await api("POST", `${src()}/proposals/${enc(p.id)}/${action}`, action === "approve" ? { edits, note: note.value.trim() } : { note: note.value.trim() });
    if (action === "approve") markStale();
    await loadTcs();
    return action === "approve" ? "로컬 JSON 반영, 시트는 Preview → 적용" : undefined;
  });
  return h("div", { class: `prop prop-${state}`, "data-ui-id": "proposals.item", "data-ui-instance": p.id },
    h("div", { class: "prop-head" },
      h("span", { class: `badge kind-${p.kind}` }, KIND_LABEL[p.kind]), " ",
      p.exists ? h("button", { type: "button", class: "link", onclick: () => select(p.tc) }, p.tc) : h("strong", {}, p.tc),
      p.base.rev !== null ? h("span", { class: "muted" }, ` r${p.base.rev} 기준`) : null,
      h("span", { class: "muted" }, ` · 작성 ${AUTHOR_LABEL[p.author] ?? p.author} · ${p.createdAt.slice(0, 16).replace("T", " ")}`),
      h("span", { class: `prop-state ps-${state}` }, label),
    ),
    p.rules.length ? h("div", { class: "muted" }, "규칙: ", p.rules.map((r) => `${r.id} ${r.from === null ? "연결 없음" : `r${r.from}`} → r${r.to}`).join(", ")) : null,
    p.kept ? h("div", {}, h("b", {}, "유지한 의도 "), p.kept) : null,
    p.changed ? h("div", {}, h("b", {}, p.kind === "deprecate" ? "폐기 이유 " : "바뀐 의도 "), p.changed) : null,
    p.undecidedReason ? h("div", { class: "banner warn" }, h("b", {}, "판단 보류: "), p.undecidedReason) : null,
    p.changes.length ? h("table", { class: "grid diff" },
      h("thead", {}, h("tr", {}, h("th", {}, "필드"), h("th", {}, "Before"), h("th", {}, editable ? "After (고칠 수 있음)" : "After"), h("th", {}, "이유"))),
      h("tbody", {}, p.changes.map((c) => {
        const edited = (p.review?.edited ?? []).find((e) => e.field === c.field);
        let after = c.after;
        if (editable) {
          const ta = h("textarea", { rows: Math.min(6, Math.max(2, c.after.split("\n").length)), "data-ui-id": "proposals.after" });
          ta.value = c.after;
          inputs.set(c.field, ta);
          after = ta;
        }
        return h("tr", {}, h("td", {}, c.field), h("td", { class: "before" }, c.before || h("span", { class: "muted" }, "(빈 칸)")),
          h("td", { class: "after" }, after, edited ? h("div", { class: "muted" }, `제안은 "${edited.proposed}"였고 검토자가 고침`) : null), h("td", {}, c.reason));
      })),
    ) : null,
    p.blockers.length && p.kind !== "undecided" ? h("ul", { class: "issues" }, p.blockers.map((b) => h("li", {}, b))) : null,
    p.review?.note ? h("div", { class: "muted" }, `메모: ${p.review.note}`) : null,
    p.status === "open" ? h("div", { class: "prop-actions" },
      note,
      h("button", { type: "button", class: "primary", disabled: !editable, "data-ui-id": "proposals.approve", title: editable ? "통째로 승인해 로컬 JSON에 반영" : "적용할 수 없는 수정안", onclick: () => decide("approve") }, "승인(반영)"),
      h("button", { type: "button", "data-ui-id": "proposals.reject", onclick: () => decide("reject") }, "거절"),
    ) : null,
  );
}

async function loadState() {
  S.state = await api("GET", "/state");
  renderSourceList();
  renderTools();
  renderFooter();
}

// ---------- tool widget (bottom center) ----------
// Equal-size buttons. Add a tool with id (UI ID suffix), label (tooltip + aria-label),
// icon (SVG path data, 24x24 stroke), run, and optional enabled(). "sep" inserts a divider.
const ICONS = {
  chevronLeft: ["M15 18l-6-6 6-6"],
  chevronRight: ["M9 18l6-6-6-6"],
};
const TOOLS = [
  {
    id: "source-prev",
    label: () => `이전 Suite${S.source > 0 ? `: ${S.state.sources[S.source - 1].label}` : " 없음"}`,
    icon: "chevronLeft",
    enabled: () => !addingRow && S.source > 0,
    run: () => switchSource(S.source - 1),
  },
  { id: "row-add", label: "빈 행 하나 추가", text: "R+", enabled: () => !addingRow && !cellEdit && S.state.sources[S.source]?.protection?.protected !== null, run: addSingleRow },
  {
    id: "source-next",
    label: () => `다음 Suite${S.source < S.state.sources.length - 1 ? `: ${S.state.sources[S.source + 1].label}` : " 없음"}`,
    icon: "chevronRight",
    enabled: () => !addingRow && S.source < S.state.sources.length - 1,
    run: () => switchSource(S.source + 1),
  },
];

function svgIcon(name) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of ICONS[name]) {
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

function renderTools() {
  if (!S.state) return;
  fill($("tool-widget"), ...TOOLS.map((t) => {
    if (t === "sep") return h("span", { class: "sep", "aria-hidden": "true" });
    const label = typeof t.label === "function" ? t.label() : t.label;
    return h("button", {
      type: "button",
      title: label,
      "aria-label": label,
      "data-ui-id": `tools.${t.id}`,
      disabled: t.enabled ? !t.enabled() : false,
      onclick: () => t.run(),
    }, t.text ?? svgIcon(t.icon));
  }));
}

// Sidebar tab list: one button per registered source, the current one highlighted.
function renderSourceList() {
  fill($("sheet-tabs"), ...S.state.sources.map((s) => h("button", {
    type: "button", role: "tab", "aria-selected": String(s.index === S.source),
    class: `${s.index === S.source ? "on" : ""} ${s.protection?.protected === true ? "protected" : s.protection?.protected === null ? "protection-unknown" : ""}`, "data-ui-id": "footer.sheets.item",
    "data-ui-instance": s.key || s.sheet, title: `Suite ${s.label} · 시트 탭 ${s.sheet}${s.protection?.protected ? " · 보호 시트: 시트 반영 차단, JSON 저장마다 확인" : s.protection?.protected === null ? " · 보호 확인 실패: 수정 차단" : ""}`,
    onclick: () => { if (s.index !== S.source) switchSource(s.index); },
  }, `${s.protection?.protected ? "보호 · " : s.protection?.protected === null ? "확인 불가 · " : ""}${s.sheet}`)));
  fill($("source-list"), ...S.state.sources.map((s) =>
    h("li", { "data-ui-instance": s.key || s.sheet }, h("button", {
      class: s.index === S.source ? "on" : "",
      "data-ui-id": "sidebar.sources.item",
      title: `Suite ${s.label} · 시트 탭 "${s.sheet}"`,
      onclick: () => { if (s.index !== S.source) switchSource(s.index); },
    },
      h("span", { class: "src-name" }, s.label),
      h("span", { class: "src-count" }, `${s.tcCount}`),
      s.sheet !== s.label ? h("span", { class: "src-sheet" }, s.sheet) : null,
    ))));
}

async function loadTcs() {
  const data = await api("GET", `${src()}/tcs`);
  S.tcs = data.tcs;
  S.issues = data.issues;
  S.snapshot = data.snapshot;
  S.health = data.health;
  S.display = data.view ?? { hiddenColumns: [] };
  if (S.selected && !S.tcs.some((t) => t.id === S.selected)) S.selected = null;
  renderRows();
  renderViewHeader();
  if (S.view === "health") renderHealth();
  renderDetail();
  renderFooter();
  renderDirty();
  if (covOn()) await loadCoverage();
  if (S.view === "rules") await loadRulesView();
  if (S.view === "proposals") await loadProposals();
}

// ---------- rows ----------
function renderRows() {
  if (cellEdit) return;
  const q = $("filter").value.trim().toLowerCase();
  // Search still looks in hidden columns: hiding is display only.
  const hiddenRows = new Set(hiddenTargets("rows"));
  const tcs = S.tcs.filter((tc) => !hiddenRows.has(tc.id) && (!q || tc.id.toLowerCase().includes(q) || Object.values(tc.fields).some((v) => v.toLowerCase().includes(q))));
  const hidden = new Set(hiddenTargets("columns"));
  const cols = columnsFor(S.tcs).filter((c) => !hidden.has(c));
  const exec = new Set(S.state.executionColumns);
  $("row-count").textContent = `${tcs.length} / ${S.tcs.length}개`;
  fill($("rows"),
    h("thead", {}, h("tr", {}, h("th", { title: "TC 정의의 Revision 번호" }, "Rev"), cols.map((c) => h("th", {
      class: `${exec.has(c) ? "exec" : ""} ${S.selectedColumn === c ? "column-selected" : ""}`, "data-column": c,
      onclick: () => showColumn(c), ondblclick: (e) => { e.stopPropagation(); renameColumnInput(e.currentTarget, c); },
      oncontextmenu: (e) => { e.preventDefault(); showColumn(c); columnMenu(e, c); },
    }, c)))),
    h(
      "tbody",
      {},
      tcs.map((tc) =>
        h(
          "tr",
          { class: tc.id === S.selected ? "sel" : "", "data-ui-instance": tc.id, onclick: () => select(tc.id), oncontextmenu: (e) => openRowMenu(e, tc.id) },
          h("td", { class: "muted" }, tc.revision ? `r${tc.revision.rev}` : "-"),
          cols.map((c) => h("td", {
            class: S.selectedCell?.id === tc.id && S.selectedCell.column === c ? "selected-cell" : "",
            "data-column": c,
            title: tc.fields[c] ?? "",
            onclick: () => markSelectedCell(tc.id, c),
            ondblclick: (e) => { e.stopPropagation(); if (c !== S.state.idColumn) editCell(tc, c); },
          }, tc.fields[c] ?? "")),
        ),
      ),
    ),
  );
  fill($("row-issues"),
    S.display.error ? h("li", {}, `열 숨김 설정을 읽지 못해 모든 열을 보입니다: ${S.display.error}`) : null,
    ...S.issues.map((i) => h("li", {}, i)));
}

function deselect() {
  S.selected = null;
  S.selectedColumn = null;
  S.selectedCell = null;
  renderRows();
  if (S.view === "health") renderHealth();
  renderDetail();
}

function select(id, tab) {
  if (cellEdit) return;
  if (S.selectedCell?.id !== id) markSelectedCell(null, null);
  S.selectedColumn = null;
  const unchanged = S.selected === id && (!tab || S.tab === tab);
  S.selected = id;
  if (tab) S.tab = tab;
  // Keep the clicked cell mounted so the browser can dispatch its second click/dblclick.
  for (const row of $("rows").querySelectorAll("tbody tr")) row.classList.toggle("sel", row.dataset.uiInstance === id);
  if (S.view === "health") renderHealth();
  if (!unchanged) renderDetail();
}

function markSelectedCell(id, column) {
  if (cellEdit) return;
  S.selectedCell = id ? { id, column } : null;
  for (const td of $("rows").querySelectorAll("tbody td[data-column]")) {
    td.classList.toggle("selected-cell", td.closest("tr").dataset.uiInstance === id && td.dataset.column === column);
  }
}

function editCell(tc, column) {
  if (cellEdit || addingRow || column === S.state.idColumn) return;
  if (S.state.sources[S.source]?.protection?.protected === null) { say("보호 상태를 확인하지 못해 수정할 수 없습니다.", "err"); return; }
  const cell = [...$("rows").querySelectorAll("tbody tr")].find((row) => row.dataset.uiInstance === tc.id)
    ?.querySelectorAll("td");
  const target = cell && [...cell].find((td) => td.dataset.column === column);
  if (!target) return;
  markSelectedCell(tc.id, column);
  const sourcePath = src();
  let saving = false;
  const initialHeight = target.clientHeight;
  const value = h("textarea", { rows: 1, class: "cell-editor", "aria-label": `${tc.id} · ${column}`, "data-ui-id": "rows.cell.value",
    onclick: (e) => e.stopPropagation(), ondblclick: (e) => e.stopPropagation() });
  value.value = tc.fields[column] ?? "";
  S.selected = null;
  S.selectedColumn = null;
  renderDetail();
  for (const row of $("rows").querySelectorAll("tbody tr")) row.classList.remove("sel");
  const cancel = () => {
    if (saving) return;
    cellEdit = null;
    renderRows();
    say("셀 편집 취소");
  };
  const editing = { tc: tc.id, column, cancel };
  cellEdit = editing;
  const save = async (direction = 0) => {
      if (saving) return;
      const cells = [...$("rows").querySelectorAll("tbody td[data-column]")].filter((td) => td.dataset.column !== S.state.idColumn);
      const next = direction ? cells[cells.indexOf(target) + direction] : undefined;
      const nextId = next?.closest("tr")?.dataset.uiInstance;
      const nextColumn = next?.dataset.column;
      saving = true;
      value.disabled = true;
      // Read the latest row so editing one cell cannot overwrite other recently changed fields.
      try {
        const data = await api("GET", `${sourcePath}/tcs`);
        const current = data.tcs.find((t) => t.id === tc.id);
        if (!current) throw new Error("TC가 없어졌습니다. 다시 불러오세요.");
        if ((current.fields[column] ?? "") !== (tc.fields[column] ?? "")) throw new Error("편집 중 셀 내용이 바뀌었습니다. 취소 후 다시 확인하세요.");
        if (value.value !== (tc.fields[column] ?? "")) {
          await api("PUT", `${sourcePath}/tcs/${enc(tc.id)}`, { fields: { ...current.fields, [column]: value.value } });
          markStale();
          cellEdit = null;
          await loadTcs();
        } else {
          cellEdit = null;
          renderRows();
        }
        say(`${tc.id} · ${column} 수정 완료`, "ok");
        if (nextId && nextColumn) {
          const nextTc = S.tcs.find((t) => t.id === nextId);
          if (nextTc) editCell(nextTc, nextColumn);
        }
      } catch (e) {
        say(`셀 수정 실패: ${e.message}`, "err");
        if (target.isConnected) { cellEdit = editing; value.focus(); }
      } finally {
        saving = false;
        value.disabled = false;
        if (cellEdit === editing && value.isConnected) value.focus();
      }
  };
  value.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") { e.preventDefault(); cancel(); }
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); }
    if (e.key === "Tab") { e.preventDefault(); save(e.shiftKey ? -1 : 1); }
  });
  target.classList.add("cell-editing");
  fill(target, value);
  const resize = () => {
    value.style.height = "auto";
    value.style.height = `${Math.max(initialHeight, value.scrollHeight)}px`;
  };
  value.addEventListener("input", resize);
  resize();
  say("Enter 반영 · Shift+Enter 줄바꿈 · Tab/Shift+Tab 반영 후 다음/이전 셀 · Esc/바깥 클릭 취소");
  value.focus();
  value.scrollIntoView({ block: "nearest", inline: "nearest" });
}

// ---------- detail ----------
function renderDetail() {
  const box = $("detail");
  if (S.selectedColumn) return;
  if (S.selected) box.setAttribute("data-ui-instance", S.selected);
  else box.removeAttribute("data-ui-instance");
  const tc = S.tcs.find((t) => t.id === S.selected);
  // The right sidebar exists only while a TC is picked; the old content stays during the slide-out.
  $("app").classList.toggle("detail-open", Boolean(tc));
  if (!tc) return;
  const tabs = [
    ["json", "JSON"],
    ["view", "펼친 보기"],
    ["edit", "편집"],
    ["history", "이력"],
  ];
  const body = h("div", { class: "detail-body" });
  fill(box,
    h("div", { class: "detail-head" }, h("strong", {}, tc.id), h("span", { class: "muted" }, ` data/…/tcs/${tc.file}`), tc.revision ? h("span", { class: "badge" }, `r${tc.revision.rev}`) : h("span", { class: "badge dim" }, "이력 없음"),
      h("button", { type: "button", class: "detail-close", title: "닫기 (Esc)", "aria-label": "상세 닫기", "data-ui-id": "detail.close", onclick: deselect }, "×")),
    tc.health ? h("div", { class: "health-box", "data-ui-id": "detail.health" },
      h("div", {}, healthBadge(tc.health), h("span", { class: "muted" }, " TC 품질 상태 (제품 Pass/Fail과 별개)")),
      tc.health.reasons.length ? h("ul", { class: "health-reasons" }, tc.health.reasons.map((r) => h("li", { class: r.state === "UNVERIFIED" ? "muted" : r.state === "BROKEN" || r.state === "CONFLICTED" ? "health-reason-error" : "warn" }, h("b", {}, r.state === "UNVERIFIED" ? "참고" : r.state), ` ${r.detail}`))) : null,
      S.health && !S.health.sheetRead ? h("div", { class: "muted" }, "충돌 여부는 Preview(시트 읽기) 후에 판정합니다.") : null) : null,
    h("div", { class: "tabs" }, tabs.map(([k, label]) => h("button", { class: S.tab === k ? "on" : "", "data-ui-id": `detail.tab.${k}`, onclick: () => { S.tab = k; renderDetail(); } }, label))),
    body,
  );
  if (S.tab === "json") body.append(h("pre", { class: "code" }, JSON.stringify({ schemaVersion: 1, id: tc.id, fields: tc.fields }, null, 2)));
  if (S.tab === "view") renderExpanded(body, tc);
  if (S.tab === "edit") renderEditor(body, tc);
  if (S.tab === "history") renderHistory(body, tc);
}

function renderExpanded(body, tc) {
  for (const [k, v] of Object.entries(tc.fields)) {
    const ex = tc.expanded[k];
    const isCtx = k === S.state.contextColumn && tc.context;
    let shown = v;
    if (ex) shown = ex.text;
    if (isCtx && tc.context.value) shown = JSON.stringify(tc.context.value, null, 2);
    body.append(
      h("div", { class: "field" },
        h("div", { class: "field-name" }, k, ex ? h("span", { class: "badge" }, "조각 펼침") : null),
        h("pre", { class: "field-val" }, shown === "" ? "—" : shown),
        ex?.unknown.length ? h("div", { class: "warn" }, `모르는 조각: ${ex.unknown.map((u) => "@" + u).join(", ")}`) : null,
        isCtx && tc.context.errors.length ? h("div", { class: "warn" }, `맥락 오류: ${tc.context.errors.join("; ")}`) : null,
      ),
    );
  }
}

function renderEditor(body, tc) {
  const cols = columnsFor(S.tcs);
  const inputs = new Map();
  const form = h("form", { class: "editor", onsubmit: (e) => e.preventDefault() });
  for (const c of cols) {
    const ro = c === S.state.idColumn;
    const ta = h("textarea", { rows: Math.min(8, Math.max(1, (tc.fields[c] ?? "").split("\n").length)), readonly: ro });
    ta.value = tc.fields[c] ?? "";
    inputs.set(c, ta);
    form.append(h("label", { class: "field" }, h("div", { class: "field-name" }, c, S.state.executionColumns.includes(c) ? h("span", { class: "badge dim" }, "실행 값") : null), ta));
  }
  const raw = h("textarea", { class: "raw", rows: 16 });
  raw.value = JSON.stringify(tc.fields, null, 2);
  let rawMode = false;
  const toggle = h("button", { type: "button", onclick: () => {
    rawMode = !rawMode;
    if (rawMode) raw.value = JSON.stringify(Object.fromEntries([...inputs].map(([k, t]) => [k, t.value])), null, 2);
    form.classList.toggle("hide", rawMode);
    raw.classList.toggle("hide", !rawMode);
    toggle.textContent = rawMode ? "양식으로" : "JSON 원문으로";
  } }, "JSON 원문으로");
  raw.classList.add("hide");

  const save = h("button", { type: "button", class: "primary", onclick: () => guard(`${tc.id} 저장`, async () => {
    const fields = rawMode ? JSON.parse(raw.value) : Object.fromEntries([...inputs].map(([k, t]) => [k, t.value]));
    await api("PUT", `${src()}/tcs/${enc(tc.id)}`, { fields });
    markStale();
    await loadTcs();
  }) }, "JSON에 저장");
  body.append(
    h("p", { class: "muted" }, "저장은 로컬 JSON만 바꿉니다. 시트에는 Preview → 적용으로 나갑니다."),
    h("div", { class: "toolbar" }, save, toggle),
    form,
    raw,
  );
}

async function renderHistory(body, tc) {
  body.append(h("p", { class: "muted" }, "불러오는 중…"));
  let data;
  try {
    data = await api("GET", `${src()}/tcs/${enc(tc.id)}/history`);
  } catch (e) {
    fill(body, h("p", { class: "warn" }, e.message));
    return;
  }
  if (S.selected !== tc.id || S.tab !== "history") return;
  const out = h("div", {});
  const label = (r) => (r.kind === "deleted" ? "삭제" : r.kind === "restore" ? `복원(r${r.from})` : { json: "JSON", sheet: "시트", both: "양쪽", baseline: "기준" }[r.via] ?? "sync");
  const list = h("ol", { class: "revs", reversed: true });
  for (const r of [...data.revisions].reverse()) {
    const panel = h("div", { class: "rev-panel" });
    list.append(
      h("li", {},
        h("div", { class: "rev-head" },
          h("strong", {}, `r${r.rev}`), " ", h("span", { class: "badge" }, label(r)), " ", h("span", { class: "muted" }, new Date(r.at).toLocaleString()),
          r.changed.length ? h("span", { class: "muted" }, ` · 바뀐 필드: ${r.changed.join(", ")}`) : null,
        ),
        r.kind === "deleted" ? null : h("div", { class: "toolbar" },
          h("button", { onclick: () => fill(panel, h("pre", { class: "code" }, JSON.stringify(r.fields, null, 2))) }, "내용 보기"),
          h("button", { onclick: () => restorePreview(tc.id, r.rev, panel) }, "이 시점으로 복원…"),
        ),
        panel,
      ),
    );
  }
  out.append(h("p", { class: "muted" }, "이력은 현재 JSON 파일과 분리해 TC ID별로 누적 보관합니다. 적용(sync)·복원 시 기록됩니다."), h("p", { class: "muted" }, `실행 값 열(${data.executionColumns.join(", ") || "없음"})은 Revision을 올리지 않고 복원해도 지금 값이 유지됩니다.`), data.revisions.length ? list : h("p", {}, "아직 이력이 없습니다. 적용(sync)하면 기록됩니다."));
  fill(body, out);
}

async function restorePreview(id, rev, panel) {
  try {
    const r = await api("POST", `${src()}/tcs/${enc(id)}/restore`, { rev });
    if (r.changes.length === 0) {
      fill(panel, h("p", { class: "muted" }, "지금 JSON의 정의가 이미 같습니다."));
      return;
    }
    fill(panel,
      diffTable(r.changes),
      h("div", { class: "toolbar" }, h("button", { class: "primary", onclick: () => guard(`${id} r${rev}로 복원`, async () => {
        await api("POST", `${src()}/tcs/${enc(id)}/restore`, { rev, apply: true });
        markStale();
        await loadTcs();
      }) }, "JSON에 복원 적용"), h("span", { class: "muted" }, "시트는 다음 Preview → 적용에서 바뀝니다.")),
    );
  } catch (e) {
    fill(panel, h("p", { class: "warn" }, e.message));
  }
}

function diffTable(changes) {
  return h("table", { class: "grid diff" },
    h("thead", {}, h("tr", {}, h("th", {}, "필드"), h("th", {}, "전"), h("th", {}, "후"))),
    h("tbody", {}, changes.map((c) => h("tr", {}, h("td", {}, c.field), h("td", { class: "before" }, c.before), h("td", { class: "after" }, c.after)))),
  );
}

// ---------- preview ----------
const STATUS = {
  same: ["", ""],
  update: ["시트 수정", "st-update"],
  add: ["시트 추가", "st-add"],
  incoming: ["JSON으로 들어옴", "st-in"],
  conflict: ["충돌", "st-conflict"],
  held: ["보류", "st-held"],
  "delete-requested": ["시트 행 삭제 필요", "st-del"],
};

function renderPreview() {
  const box = $("preview");
  const p = S.preview.get(S.source);
  const applyBtn = $("apply");
  if (!p) {
    applyBtn.disabled = true;
    fill(box, h("p", { class: "muted" }, "아직 Preview가 없습니다."));
    return;
  }
  const stale = S.stale.has(S.source);
  const c = p.counts;
  const nothing = c.sheetUpdate + c.sheetAdd + c.jsonWrite + c.jsonDelete === 0;
  const mustConfirm = p.deletes.needsConfirm;
  const confirmInput = h("input", { type: "number", min: 0, class: "confirm-count", placeholder: String(p.deletes.count) });
  const mustConfirmClears = p.clears.needsConfirm;
  const clearInput = h("input", { type: "number", min: 0, class: "confirm-clears", placeholder: String(p.clears.count) });
  const canApply = () => S.state.sources[S.source]?.protection?.protected !== true && S.state.sources[S.source]?.protection?.protected !== null && !stale && p.blockers.length === 0 && !nothing
    && (!mustConfirm || Number(confirmInput.value) === p.deletes.count)
    && (!mustConfirmClears || Number(clearInput.value) === p.clears.count);
  confirmInput.addEventListener("input", () => { applyBtn.disabled = !canApply(); });
  clearInput.addEventListener("input", () => { applyBtn.disabled = !canApply(); });
  applyBtn.disabled = !canApply();
  const onlyChanged = h("input", { type: "checkbox", checked: true });
  const grid = h("div", { class: "table-wrap" });
  const drawGrid = () => fill(grid, previewGrid(p, onlyChanged.checked));
  onlyChanged.addEventListener("change", drawGrid);
  drawGrid();

  fill(box,
    stale ? h("div", { class: "banner warn" }, "Preview 이후 JSON이 바뀌었습니다. 적용하려면 다시 Preview하세요.") : null,
    p.blockers.length ? h("div", { class: "banner err" }, h("strong", {}, "차단: "), p.blockers.join(" / ")) : null,
    mustConfirm ? h("div", { class: "banner err" },
      h("strong", {}, `대량 삭제 확인: `),
      `JSON ${p.deletes.count}개가 삭제됩니다(시트에서 행이 사라짐, 기준 ${p.deletes.limit}개 초과). 아래 "들어온 변경"에서 대상을 확인하고, 맞으면 개수를 입력하세요 `,
      confirmInput,
      h("div", { class: "muted" }, "지운 TC는 이력에서 되살릴 수 있습니다. 기준은 설정 deleteGuard."),
    ) : null,
    mustConfirmClears ? h("div", { class: "banner err" },
      h("strong", {}, "대량 비우기 확인: "),
      `채워진 칸 ${p.clears.count}개가 빈 칸이 됩니다(기준 ${p.clears.limit}개 초과). 대상을 확인하고, 맞으면 개수를 입력하세요 `,
      clearInput,
      h("table", { class: "grid diff" },
        h("thead", {}, h("tr", {}, h("th", {}, "TC"), h("th", {}, "필드"), h("th", {}, "비워지는 곳"), h("th", {}, "지금 값"))),
        h("tbody", {}, p.clears.cells.map((c) => h("tr", {}, h("td", {}, c.id), h("td", {}, c.field), h("td", {}, c.side === "sheet" ? "시트(JSON에서 비움)" : "JSON(시트에서 비움)"), h("td", { class: "before" }, c.before)))),
      ),
      h("div", { class: "muted" }, "실행 값 열과 열 이름 변경으로 옮겨진 값은 세지 않습니다. 기준은 설정 clearGuard."),
    ) : null,
    h("div", { class: "chips" },
      chip("시트 수정", c.sheetUpdate, "st-update"), chip("시트 추가", c.sheetAdd, "st-add"), chip("JSON으로 들어옴", c.jsonWrite, "st-in"),
      chip("JSON 삭제", c.jsonDelete, "st-del"), chip("시트 행 삭제 필요", c.deleteRequested, "st-del"), chip("충돌", c.conflicts, "st-conflict"), chip("보류", c.held, "st-held"),
    ),
    nothing && !c.conflicts ? h("p", { class: "muted" }, "바뀔 것이 없습니다: 시트와 JSON이 같습니다.") : null,
    h("h3", {}, `적용 후 시트 모습 — ${p.label} (${p.sheet})`),
    h("label", { class: "muted" }, onlyChanged, " 바뀌는 행만"),
    h("p", { class: "legend" }, h("span", { class: "cell-out" }, "칠한 칸"), " = 적용하면 시트에 쓰는 값(마우스를 올리면 지금 값)."),
    grid,
    p.incoming.length ? h("h3", {}, "들어온 변경 (시트 → JSON)") : null,
    p.incoming.map((i) => h("div", { class: "incoming" }, h("strong", {}, i.id), " ", i.kind === "delete" ? h("span", { class: "badge st-del" }, "시트에서 삭제됨 → JSON 삭제") : diffTable(i.changes))),
    p.conflicts.length ? h("h3", {}, "충돌 (양쪽 모두 손대지 않음)") : null,
    p.conflicts.length ? h("table", { class: "grid diff" },
      h("thead", {}, h("tr", {}, h("th", {}, "TC"), h("th", {}, "필드"), h("th", {}, "기준"), h("th", {}, "JSON"), h("th", {}, "시트"))),
      h("tbody", {}, p.conflicts.map((x) => x.kind === "field"
        ? h("tr", {}, h("td", {}, x.id), h("td", {}, x.field), h("td", {}, x.base), h("td", {}, x.json), h("td", {}, x.sheet))
        : h("tr", {}, h("td", {}, x.id), h("td", { colspan: 4 }, x.kind === "deleted-in-sheet-edited-in-json" ? "시트에서 삭제, JSON에서 수정" : "JSON에서 삭제, 시트에서 수정")))),
    ) : null,
    p.held.length ? h("h3", {}, "보류") : null,
    h("ul", { class: "issues" }, p.held.map((x) => h("li", {}, `${x.id}: ${x.reason}`))),
    p.issues.length ? h("h3", {}, "주의") : null,
    h("ul", { class: "issues" }, p.issues.map((i) => h("li", {}, i))),
  );
}

function chip(label, n, cls) {
  return h("span", { class: `chip ${n ? cls : "dim"}` }, `${label} ${n}`);
}

function previewGrid(p, onlyChanged) {
  const rows = onlyChanged ? p.rows.filter((r) => r.status !== "same") : p.rows;
  if (rows.length === 0) return h("p", { class: "muted" }, onlyChanged ? "시트에서 바뀌는 행이 없습니다." : "시트에 행이 없습니다.");
  return h("table", { class: "grid" },
    h("thead", {}, h("tr", {}, h("th", {}, "행"), h("th", {}, "상태"), p.headers.map((c) => h("th", {}, c)))),
    h("tbody", {}, rows.map((r) => {
      const [label, cls] = STATUS[r.status];
      return h("tr", { class: cls },
        h("td", { class: "muted" }, r.rowNumber ?? "새 행"),
        h("td", {}, label ? h("span", { class: `badge ${cls}`, title: r.note ?? "" }, label) : ""),
        r.cells.map((cell) => h("td", { class: cell.before !== undefined ? "cell-out" : "", title: cell.before !== undefined ? `지금: ${cell.before || "(빈 칸)"}` : cell.value }, cell.value)),
      );
    })),
  );
}

// ---------- sources ----------
function renderSources() {
  const box = $("sources");
  const st = S.state;
  const initBox = h("div", { id: "init-result" });
  fill(box,
    h("p", { class: "muted" }, `공급자: ${st.provider === "sheets" ? "Google Sheets" : "로컬 파일(시험용)"} · ID 열 "${st.idColumn}" · 축 ${st.axes.join(", ") || "없음"} · 실행 값 열 ${st.executionColumns.join(", ") || "없음"} · 삭제 확인 기준 ${st.deleteGuard} · 비우기 확인 기준 ${st.clearGuard}`),
    ...st.sources.map((s) => {
      const p = S.preview.get(s.index);
      return h("div", { class: "card" },
        h("div", { class: "card-head" }, h("strong", {}, s.label), h("span", { class: "muted" }, ` 시트 탭 "${s.sheet}"${s.spreadsheetId ? ` · 파일 ${s.spreadsheetId}` : " · 기본 파일"}`)),
        h("div", {}, `JSON TC ${s.tcCount}개 · 마지막 적용 ${s.syncedAt ? new Date(s.syncedAt).toLocaleString() : "없음"}`),
        p
          ? h("div", {}, "헤더: ",
              p.header.missing.length ? h("span", { class: "warn" }, `설정에 있으나 시트에 없는 열 ${p.header.missing.join(", ")} (아래 '탭·헤더 준비'로 추가)`) : h("span", { class: "ok" }, "설정 열 모두 있음"),
              p.header.unknown.length ? h("span", { class: "muted" }, ` · 설정에 없는 시트 열 ${p.header.unknown.join(", ")}`) : null)
          : h("div", { class: "muted" }, "헤더 상태는 이 Suite를 Preview하거나 '탭·헤더 준비'를 미리 보면 보입니다."),
        s.issues.length ? h("ul", { class: "issues" }, s.issues.map((i) => h("li", {}, i))) : null,
        h("div", { class: "toolbar" },
          h("button", { onclick: () => { switchSource(s.index); showView("rows"); } }, "행 보기"),
          h("button", { onclick: () => { switchSource(s.index); showView("preview"); } }, "Preview로"),
          st.configEditable && s.key !== "" && st.sources.length > 1 ? h("button", { class: "danger", onclick: () => removeSource(s) }, "등록 해제") : null,
        ),
      );
    }),
    h("h3", {}, "탭·헤더 준비 (init)"),
    h("p", { class: "muted" }, `없는 탭을 만들고, 빈 헤더를 채우고, 설정 columns 중 빠진 열을 끝에 붙입니다${st.fragmentSheet ? ` (조각 탭 "${st.fragmentSheet}" 포함)` : ""}. 기존 열 이름·순서·데이터 행은 건드리지 않습니다.`),
    h("div", { class: "toolbar" }, h("button", { class: "primary", onclick: () => initPreview(initBox) }, "시트 읽고 미리 보기")),
    initBox,
    h("h3", {}, "Suite 등록 (시트 탭 연결)"),
    addSourceForm(),
  );
}

async function initPreview(box) {
  await guard("탭·헤더 미리 보기", async () => {
    const r = await api("POST", "/init", {});
    const what = (t) => t.refused ? h("span", { class: "warn" }, `건드리지 않음: ${t.refused}`)
      : t.create ? `탭 생성 + 헤더 ${t.added.join(" | ")}`
      : t.added.length === 0 ? h("span", { class: "muted" }, "변경 없음")
      : t.existing.length === 0 ? `빈 헤더 채움 ${t.added.join(" | ")}`
      : `끝에 열 추가 ${t.added.join(" | ")}`;
    fill(box,
      h("table", { class: "grid" },
        h("thead", {}, h("tr", {}, h("th", {}, "파일"), h("th", {}, "탭"), h("th", {}, "할 일"))),
        h("tbody", {}, r.tabs.map((t) => h("tr", {}, h("td", { class: "muted" }, t.spreadsheetId ?? "기본"), h("td", {}, t.sheet), h("td", {}, what(t))))),
      ),
      r.changes === 0 ? h("p", { class: "muted" }, "바꿀 것이 없습니다.") : h("div", { class: "toolbar" }, h("button", { class: "danger", onclick: () => {
        if (!confirm(`시트 ${r.changes}개 탭의 탭·헤더를 바꿀까요? 데이터 행은 건드리지 않습니다.`)) return;
        guard("탭·헤더 준비", async () => {
          await api("POST", "/init", { apply: true, planId: r.planId });
          S.preview.clear();
          S.stale.clear();
          fill(box, h("div", { class: "banner ok" }, "반영했습니다. 각 Suite를 다시 Preview하세요."));
        });
      } }, "시트에 반영")),
    );
  });
}

function addSourceForm() {
  const st = S.state;
  if (!st.configEditable) return h("p", { class: "muted" }, "설정 파일 경로 없이 시작되어 등록할 수 없습니다(CLI serve로 시작하세요).");
  if (st.sources.length === 1 && st.sources[0].key === "") {
    return h("p", { class: "muted" }, '설정이 단일 "sheet" 형식입니다. Suite를 여럿 두려면 설정을 "sources"로 바꾸고 기존 data 폴더를 옮겨야 합니다(README "여러 시트").');
  }
  const key = h("input", { placeholder: "key (폴더 이름: 글자·숫자·_·-)" });
  const sheet = h("input", { placeholder: "시트 탭 이름" });
  const file = h("input", { placeholder: "스프레드시트 ID (비우면 기본 파일)" });
  const form = h("form", { class: "toolbar", onsubmit: (e) => {
    e.preventDefault();
    guard("Suite 등록", async () => {
      await api("POST", "/sources", { key: key.value.trim(), sheet: sheet.value.trim(), spreadsheetId: file.value.trim() });
      S.preview.clear();
      S.stale.clear();
      await loadState();
      renderSources();
      return "시트에 탭이 없으면 '탭·헤더 준비'로 만드세요";
    });
  } }, key, sheet, st.provider === "sheets" ? file : null, h("button", { type: "submit", class: "primary" }, "등록"));
  return h("div", {}, form, h("p", { class: "muted" }, "설정 파일의 sources에 한 줄을 더합니다. 열 구성·축은 다른 Suite와 같이 씁니다."));
}

function removeSource(s) {
  if (!confirm(`"${s.label}" Suite를 설정에서 뺄까요? 시트와 JSON·이력 파일은 지우지 않습니다.`)) return;
  guard("등록 해제", async () => {
    const r = await api("DELETE", `/sources/${s.index}`, { key: s.key });
    S.preview.clear();
    S.stale.clear();
    S.source = 0;
    S.selected = null;
    await loadState();
    await loadTcs();
    renderSources();
    return r.note;
  });
}
async function switchSource(i) {
  if (cellEdit) return;
  S.selectedColumn = null;
  S.selectedCell = null;
  S.source = Number(i);
  S.selected = null;
  renderSourceList();
  renderTools();
  await guard("TC 불러오기", loadTcs);
  renderPreview();
}

// ---------- wiring ----------
mountHelp($("help-slot"));
$("sidebar-toggle").addEventListener("click", () => {
  const collapsed = $("app").classList.toggle("sidebar-collapsed");
  $("sidebar-content").hidden = collapsed;
  $("sidebar-toggle").textContent = collapsed ? ">" : "<";
  $("sidebar-toggle").setAttribute("aria-expanded", String(!collapsed));
  $("sidebar-toggle").setAttribute("aria-label", collapsed ? "사이드바 펼치기" : "사이드바 접기");
});
$("views").addEventListener("click", (e) => {
  const v = e.target.closest("button")?.dataset.view;
  if (v) showView(v);
});
$("filter").addEventListener("input", renderRows);
$("health-filter").addEventListener("change", renderHealth);
$("rules-preview").addEventListener("click", () => guard("규칙 탭 Preview", rulesPreview));
$("rules-apply").addEventListener("click", () => guard("규칙 적용", rulesApply));
$("prop-filter").addEventListener("change", renderProposals);
for (const id of ["cov-a", "cov-b"]) $(id).addEventListener("change", () => {
  S.cov[id === "cov-a" ? "a" : "b"] = $(id).value;
  if (S.cov.a === S.cov.b) S.cov[id === "cov-a" ? "b" : "a"] = S.state.axes.find((x) => x !== $(id).value) ?? "";
  S.cov.cell = null;
  guard("Coverage", loadCoverage);
});
$("new-tc").addEventListener("click", manageTcs);
$("import").addEventListener("click", () => $("import-file").click());
$("import-file").addEventListener("change", (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  if (files.length) importFiles(files);
});
$("export").addEventListener("click", exportModal);
$("save").addEventListener("click", saveModal);
$("dirty").addEventListener("click", saveModal);
document.addEventListener("keydown", (e) => {
  if (cellEdit && !MODAL.close) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && !document.body.hasAttribute("data-inspecting")) {
    e.preventDefault();
    if (!MODAL.close) saveModal();
    return;
  }
  if (e.key !== "Escape" || document.body.hasAttribute("data-inspecting")) return;
  if (closeMenu()) return;
  if (MODAL.close) return MODAL.close();
  if (S.selected && !e.target.closest?.("input, textarea, select")) deselect();
});
// The columns button toggles its own menu, so a press on it must not close the menu first.
window.addEventListener("pointerdown", (e) => { if (!e.target.closest?.(".ctx-menu, #columns-btn")) closeMenu(); });
window.addEventListener("blur", () => closeMenu());
let detailPointerGesture = false;
document.addEventListener("pointerdown", (e) => {
  detailPointerGesture = e.composedPath().includes($("detail-wrap"));
}, true);
document.addEventListener("pointerup", (e) => {
  detailPointerGesture ||= e.composedPath().includes($("detail-wrap"));
}, true);
window.addEventListener("pointercancel", () => { detailPointerGesture = false; }, true);
window.addEventListener("blur", () => { detailPointerGesture = false; });
document.addEventListener("click", (e) => {
  const touchedDetail = detailPointerGesture;
  detailPointerGesture = false;
  if ((!S.selected && !S.selectedColumn) || document.body.hasAttribute("data-inspecting")) return;
  // Text selection can end outside the panel and retarget click to a common ancestor.
  if (touchedDetail && e.detail > 0) return;
  // A tab can replace its own DOM before this listener runs. Preserve the original click origin.
  if (e.composedPath().includes($("detail-wrap"))) return;
  if (e.target.closest("#detail-wrap, #rows tbody tr, #rows thead th, #health-table tbody tr, #modal-root, #menu-root, [data-dev-inspector]")) return;
  deselect();
});
// An outside click cancels this draft; that click must not also open a TC sidebar.
document.addEventListener("click", (e) => {
  if (cellEdit && !e.target.closest(".cell-editor, #modal-root, [data-dev-inspector]")) {
    cellEdit.cancel();
    e.preventDefault();
    e.stopImmediatePropagation();
  }
}, true);
$("run-preview").addEventListener("click", () => guard("시트 읽고 Preview", async () => {
  const p = await api("POST", `${src()}/preview`);
  S.preview.set(S.source, p);
  S.stale.delete(S.source);
  renderPreview();
  await loadTcs(); // Health CONFLICTED comes from this Preview
}));
$("apply").addEventListener("click", () => {
  const p = S.preview.get(S.source);
  if (!p) return;
  const c = p.counts;
  if (!confirm(`적용할까요?\n시트 수정 ${c.sheetUpdate} · 시트 추가 ${c.sheetAdd} · JSON 쓰기 ${c.jsonWrite} · JSON 삭제 ${c.jsonDelete}\n충돌·보류 TC는 손대지 않습니다.`)) return;
  guard("적용", async () => {
    const confirmEl = document.querySelector(".confirm-count");
    const allowDeletes = p.deletes.needsConfirm && confirmEl ? Number(confirmEl.value) : undefined;
    const clearEl = document.querySelector(".confirm-clears");
    const allowClears = p.clears.needsConfirm && clearEl ? Number(clearEl.value) : undefined;
    const r = await api("POST", `${src()}/apply`, { planId: p.planId, allowDeletes, allowClears });
    S.preview.delete(S.source);
    fill($("preview"),
      h("div", { class: "banner ok" }, `적용 완료. 새 Revision ${r.revisions.length}개${r.revisions.length ? `: ${r.revisions.map((x) => `${x.id} r${x.rev}${x.kind === "deleted" ? " 삭제" : ""}`).join(", ")}` : ""}${r.conflicts || r.held ? ` · 충돌 ${r.conflicts}, 보류 ${r.held}은 그대로` : ""}`),
    );
    $("apply").disabled = true;
    await loadState();
    await loadTcs();
  });
});

guard("데이터 읽기", async () => {
  await loadState();
  await loadTcs();
});

// ---------- footer ----------
function renderFooter() {
  if (!S.state) return;
  const s = S.state.sources[S.source];
  if (!s) return;
  $("footer-info").textContent = `Suite ${s.label} · 시트 탭 "${s.sheet}" · TC ${S.tcs.length}개 · 마지막 적용 ${s.syncedAt ? new Date(s.syncedAt).toLocaleString() : "없음"}`;
}

// ---------- modal ----------
// One modal at a time. actions: [{ label, kind?: "primary"|"danger", run?: () => any, disabled? }];
// an action without run just closes. run may return false to keep the modal open.
const MODAL = { close: null };
function openModal({ id, title, body, actions = [] }) {
  if (MODAL.close) MODAL.close();
  const close = () => {
    backdrop.remove();
    MODAL.close = null;
    if (prevFocus?.isConnected) prevFocus.focus();
  };
  const prevFocus = document.activeElement;
  const buttons = actions.map((a) => h("button", {
    type: "button",
    class: a.kind ?? "",
    disabled: a.disabled,
    onclick: async () => {
      if (!a.run) return close();
      const keep = await a.run();
      if (keep !== false) close();
    },
  }, a.label));
  const dialog = h("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": title, "data-ui-id": `modal.${id}` },
    h("header", {}, title, h("button", { type: "button", "aria-label": "닫기", onclick: close }, "×")),
    h("div", { class: "modal-body" }, body),
    buttons.length ? h("footer", {}, buttons) : null,
  );
  const backdrop = h("div", { class: "modal-backdrop", onpointerdown: (e) => { if (e.target === backdrop) close(); } }, dialog);
  $("modal-root").append(backdrop);
  MODAL.close = close;
  (dialog.querySelector("input, .primary, .danger") ?? buttons.at(-1))?.focus();
  return close;
}

// ---------- row context menu and delete ----------
function closeMenu() {
  const had = $("menu-root").firstChild !== null;
  $("menu-root").replaceChildren();
  return had;
}

function openRowMenu(e, id) {
  if (e.target.closest(".cell-editor")) return; // Keep the native text editing menu.
  e.preventDefault();
  if (cellEdit) return;
  closeMenu();
  const column = e.target.closest("td")?.dataset.column;
  const tc = S.tcs.find((t) => t.id === id);
  const menu = h("div", { class: "ctx-menu", role: "menu", "data-ui-id": "rows.menu", "data-ui-instance": id },
    h("button", { type: "button", role: "menuitem", "data-ui-id": "rows.menu.edit", disabled: !column || column === S.state.idColumn,
      onclick: () => { closeMenu(); if (tc) editCell(tc, column); } }, "편집"),
    h("button", { type: "button", role: "menuitem", onclick: () => { closeMenu(); select(id); } }, "열기"),
  );
  $("menu-root").append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(e.clientX, innerWidth - r.width - 8)}px`;
  menu.style.top = `${Math.min(e.clientY, innerHeight - r.height - 8)}px`;
  menu.querySelector("button")?.focus();
}

function manageTcs() {
  openModal({ id: "manage", title: "TC 관리", body: h("div", { class: "tc-manager" },
    h("p", {}, `Suite ${S.state.sources[S.source].label} · 전체 ${S.tcs.length}행`),
    h("p", { class: "muted" }, "새 행은 아래 도구의 R+로 하나씩 추가합니다."),
    h("details", { class: "tc-existing-list" }, h("summary", {}, "행 번호·TC ID 목록"),
      h("pre", { class: "code tc-id-list", tabindex: 0, "aria-label": "현재 TC 목록" }, S.tcs.map((tc, i) => `${i + 1}. ${tc.id}`).join("\n")))), actions: [{ label: "닫기" }] });
}

let addingRow = false;
async function addSingleRow() {
  if (addingRow || cellEdit) return;
  addingRow = true;
  renderTools();
  try {
    const result = await api("POST", `${src()}/rows`, {});
    $("filter").value = "";
    markStale();
    await loadTcs();
    await loadState();
    showView("rows");
    const row = [...$("rows").querySelectorAll("tbody tr")].find((r) => r.dataset.uiInstance === result.id);
    row?.scrollIntoView({ block: "nearest" });
    say("빈 행 하나를 추가했습니다.", "ok");
  } catch (e) { say(e.message, "err"); }
  finally { addingRow = false; renderTools(); }
}

async function showColumn(column) {
  if (cellEdit) return;
  markSelectedCell(null, null);
  S.selected = null; S.selectedColumn = column;
  $("app").classList.add("detail-open");
  $("detail").setAttribute("data-ui-instance", column);
  fill($("detail"), h("div", { class: "detail-head" }, h("strong", {}, column), h("button", { onclick: deselect, "aria-label": "상세 닫기" }, "×")), h("p", { class: "muted" }, "공통 컬럼 설정 JSON · 인증정보를 제외한 표시용 정보"));
  try {
    const metadata = await api("GET", "/columns");
    if (S.selectedColumn !== column) return;
    $("detail").append(h("pre", { class: "code", "data-ui-id": "detail.column.json" }, JSON.stringify({ selectedColumn: column, ...metadata }, null, 2)));
  } catch (e) { if (S.selectedColumn === column) say(e.message, "err"); }
  for (const th of $("rows").querySelectorAll("thead th")) th.classList.toggle("column-selected", th.dataset.column === column);
}

function renameColumnInput(th, from) {
  if (cellEdit || th.querySelector("input")) return;
  const input = h("input", { type: "text", value: from, "aria-label": "컬럼 이름" });
  input.addEventListener("click", (e) => e.stopPropagation());
  input.addEventListener("dblclick", (e) => e.stopPropagation());
  input.addEventListener("blur", () => { if (input.isConnected) fill(th, from); });
  input.addEventListener("keydown", (e) => {
    e.stopPropagation(); if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") { e.preventDefault(); fill(th, from); }
    if (e.key !== "Enter") return;
    e.preventDefault(); const to = input.value.trim(); fill(th, from);
    if (!to || to === from) return;
    openModal({ id: "column-rename", title: "컬럼 이름 변경", body: [h("p", {}, "정말 이름을 바꾸겠습니까?"), h("p", {}, `${from} → ${to}`), h("p", { class: "muted" }, "공통 설정과 모든 Suite의 로컬 TC 필드 이름을 바꿉니다. 시트의 열 이름은 별도로 맞춰야 하며, Preview에서 확인 전 적용하지 마세요.")],
      actions: [{ label: "취소" }, { label: "확인", kind: "primary", run: async () => {
        try { await api("POST", "/columns", { from, to }); S.selectedColumn = null; S.preview.clear(); S.stale.clear(); await loadState(); await loadTcs(); showColumn(to); }
        catch (e) { say(e.message, "err"); return false; }
      } }] });
  });
  fill(th, input); input.focus(); input.select();
}

function columnMenu(e, column) {
  closeMenu();
  const menu = h("div", { class: "ctx-menu", role: "menu", "data-ui-id": "columns.menu" },
    h("button", { onclick: () => { closeMenu(); const th = [...$("rows").querySelectorAll("thead th")].find((t) => t.dataset.column === column); if (th) renameColumnInput(th, column); } }, "이름 변경"),
    h("button", { disabled: column === S.state.idColumn, onclick: () => { closeMenu(); const n = S.tcs.filter((tc) => (tc.fields[column] ?? "").trim()).length; if (n) confirmHide(column, n); else setColumnHidden(column, true); } }, "열 숨기기"));
  $("menu-root").append(menu);
  menu.style.left = `${Math.max(8, Math.min(e.clientX, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(e.clientY, innerHeight - menu.offsetHeight - 8))}px`;
}

// ---------- import (불러오기) ----------
// Each file may hold one TC ({schemaVersion?, id, fields}) or an array of them.
async function importFiles(files) {
  const records = [];
  const local = [];
  for (const f of files) {
    let data;
    try {
      data = JSON.parse((await f.text()).replace(/^﻿/, ""));
    } catch (e) {
      local.push({ name: f.name, id: null, action: "invalid", changed: [], reason: `JSON이 아님 (${e.message})` });
      continue;
    }
    const list = Array.isArray(data) ? data : [data];
    list.forEach((r, i) => records.push({ ...(typeof r === "object" && r !== null ? r : {}), name: list.length > 1 ? `${f.name} [${i + 1}]` : f.name }));
  }
  let plan = { planId: null, counts: { add: 0, update: 0, same: 0, invalid: 0 }, items: [] };
  if (records.length) {
    try {
      plan = await api("POST", `${src()}/import`, { records });
    } catch (e) {
      say(`불러오기 실패: ${e.message}`, "err");
      return;
    }
  }
  const items = [...plan.items, ...local];
  const counts = { ...plan.counts, invalid: plan.counts.invalid + local.length };
  const writes = counts.add + counts.update;
  const ACT = { add: ["추가", "act-add"], update: ["수정", "act-update"], same: ["같음", "act-same"], invalid: ["건너뜀", "act-invalid"] };
  openModal({
    id: "import",
    title: `JSON 불러오기 · Suite ${S.state.sources[S.source].label}`,
    body: [
      h("p", {}, `파일 ${files.length}개 · 추가 ${counts.add} · 수정 ${counts.update} · 같음 ${counts.same} · 건너뜀 ${counts.invalid}`),
      h("p", { class: "muted" }, "로컬 JSON만 바뀝니다. 수정은 파일 내용으로 TC 전체를 바꿉니다. 시트에는 Preview → 적용으로 나갑니다."),
      h("table", { class: "grid diff" },
        h("thead", {}, h("tr", {}, h("th", {}, "파일"), h("th", {}, "ID"), h("th", {}, "동작"), h("th", {}, "내용"))),
        h("tbody", {}, items.map((x) => h("tr", {},
          h("td", {}, x.name), h("td", {}, x.id ?? "—"),
          h("td", { class: ACT[x.action][1] }, ACT[x.action][0]),
          h("td", { class: "muted" }, x.action === "invalid" ? x.reason : x.action === "same" ? "" : x.changed.join(", "))))),
      ),
    ],
    actions: [
      { label: "취소" },
      { label: writes ? `${writes}개 가져오기` : "가져올 것 없음", kind: "primary", disabled: !writes, run: () => guard("불러오기", async () => {
        const r = await api("POST", `${src()}/import`, { records, apply: true, planId: plan.planId });
        const s = S.state.sources[S.source];
        workOrigins.set(s.key || s.sheet, `이번 세션에서 가져옴: ${[...new Set(plan.items.filter((x) => x.action === "add" || x.action === "update").map((x) => x.name))].join(", ")} · 기존 TC와 합침`);
        markStale();
        await loadTcs();
        await loadState();
        return `${r.applied}개 반영`;
      }) },
    ],
  });
}

// ---------- export (내보내기) ----------
function exportModal() {
  const s = S.state.sources[S.source];
  openModal({
    id: "export",
    title: `내보내기 · Suite ${s.label}`,
    body: h("div", { class: "choice" },
      h("button", { type: "button", "data-ui-id": "modal.export.sheet", onclick: () => {
        MODAL.close();
        showView("preview");
        $("run-preview").click();
      } }, h("strong", {}, "현재 시트에 반영"), h("span", {}, `시트 탭 "${s.sheet}"를 읽어 Preview를 만듭니다. 바뀔 칸을 확인한 뒤 '적용'을 눌러야 시트에 씁니다.`)),
      h("button", { type: "button", "data-ui-id": "modal.export.zip", onclick: () => { MODAL.close(); downloadZip(s); } },
        h("strong", {}, "ZIP 파일로 JSON 다운로드"), h("span", {}, `TC ${S.tcs.length}개를 저장 형식 그대로(파일 하나에 TC 하나) 묶어 내려받습니다. 불러오기로 다시 가져올 수 있습니다.`)),
    ),
    actions: [{ label: "닫기" }],
  });
}

function downloadZip(s) {
  const te = new TextEncoder();
  const folder = (s.key || s.sheet).replace(/[\\/:*?"<>|]/g, "_");
  const files = S.tcs.map((tc) => ({
    name: `${folder}/${tc.file}`,
    data: te.encode(JSON.stringify({ schemaVersion: 1, id: tc.id, fields: tc.fields }, null, 2) + "\n"),
  }));
  const blob = makeZip(files);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "");
  const a = h("a", { href: URL.createObjectURL(blob), download: `tc-${folder}-${stamp}.zip` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  say(`ZIP 다운로드: TC ${files.length}개`, "ok");
}

// Minimal ZIP writer (stored, no compression; UTF-8 names). Enough for a few thousand small JSON files.
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function makeZip(files) {
  const te = new TextEncoder();
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = te.encode(f.name);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true); // stored
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(local, name, f.data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, time, true);
    cen.setUint16(14, date, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, f.data.length, true);
    cen.setUint32(24, f.data.length, true);
    cen.setUint16(28, name.length, true);
    cen.setUint32(42, offset, true);
    central.push(cen, name);
    offset += 30 + name.length + f.data.length;
  }
  const cenSize = central.reduce((n, p) => n + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: "application/zip" });
}

// ---------- snapshots (저장) ----------
const fmtTime = (iso) => new Date(iso).toLocaleString();
const diffText = (d) => [d.added && `추가 ${d.added}`, d.removed && `삭제 ${d.removed}`, d.changed && `수정 ${d.changed}`].filter(Boolean).join(" · ");

function renderDirty() {
  renderWorkOrigin();
  const st = S.snapshot;
  const dirty = Boolean(st?.dirty);
  $("save-dot").hidden = !dirty;
  $("dirty").hidden = !dirty;
  if (!dirty) return;
  const text = st.error ? `저장 기록을 읽지 못함` : !st.latest ? "저장 기록 없음" : `저장 안 된 변경 (${diffText(st.diff)})`;
  $("dirty-text").textContent = text;
  $("dirty").title = st.error ? st.error : `마지막 저장 ${st.latest ? fmtTime(st.latest.at) : "없음"} · 눌러서 저장`;
}

function renderWorkOrigin() {
  const s = S.state?.sources[S.source];
  if (!s) return;
  const files = S.tcs.map((tc) => tc.file);
  const latest = S.snapshot?.latest;
  const parts = [`Suite ${s.label}`];
  if (latest) parts.push(`마지막 저장: ${latest.label || latest.id} (${latest.id}.json)`);
  $("work-origin").textContent = parts.join(" · ");
  $("work-origin").title = [...parts, ...files].join("\n");
}

async function saveModal() {
  const s = S.state.sources[S.source];
  let data;
  try {
    data = await api("GET", `${src()}/snapshots`);
  } catch (e) {
    say(`저장 목록 실패: ${e.message}`, "err");
    return;
  }
  const { snapshots, max, state } = data;
  const label = h("input", { type: "text", placeholder: "이름 (선택, 예: 릴리스 1.2 전)", maxlength: 80, autocomplete: "off" });
  const unpinned = snapshots.filter((x) => !x.pinned);
  const full = snapshots.length >= max;
  const willDrop = full ? unpinned[0] : null;
  const allPinned = full && !willDrop;
  const save = async () => {
    await guard("저장", async () => {
      const r = await api("POST", `${src()}/snapshots`, { label: label.value });
      await loadTcs();
      return `${r.saved.label || r.saved.id} (TC ${r.saved.count}개)${r.dropped.length ? ` · 오래된 ${r.dropped.map((x) => x.label || x.id).join(", ")} 지움` : ""}`;
    });
  };
  label.addEventListener("keydown", (e) => { if (e.key === "Enter" && !allPinned) { e.preventDefault(); save().then(() => MODAL.close?.()); } });
  const latestId = snapshots.at(-1)?.id;
  openModal({
    id: "save",
    title: `저장 · Suite ${s.label}`,
    body: [
      h("p", {}, state.dirty
        ? (state.latest ? `마지막 저장 이후 ${diffText(state.diff)}.` : "아직 저장한 적이 없습니다.")
        : "마지막 저장과 같습니다."),
      h("p", { class: "muted" }, `로컬 JSON(지금 작업대 상태)을 기록합니다. 시트는 읽지 않습니다. Suite마다 최대 ${max}개, 넘으면 고정하지 않은 가장 오래된 것부터 지웁니다.`),
      h("div", { class: "save-row" }, label),
      willDrop ? h("p", { class: "warn" }, `${max}개가 차 있어 저장하면 "${willDrop.label || willDrop.id}"(${fmtTime(willDrop.at)})가 지워집니다.`) : null,
      allPinned ? h("p", { class: "warn" }, `${max}개가 모두 고정돼 저장할 수 없습니다. 고정을 풀거나 하나를 지우세요.`) : null,
      h("h3", {}, `저장 기록 ${snapshots.length}/${max}`),
      snapshots.length ? h("ul", { class: "snap-list", "data-ui-id": "modal.save.list" }, [...snapshots].reverse().map((x) => h("li", { class: x.id === latestId ? "latest" : "", "data-ui-instance": x.id },
        h("span", { class: "snap-name" }, `${x.pinned ? "📌 " : ""}${x.label || "(이름 없음)"}`),
        h("span", { class: "snap-meta" }, `${fmtTime(x.at)} · TC ${x.count}개${x.id === latestId ? " · 최신" : ""}`),
        h("span", { class: "snap-acts" },
          h("button", { type: "button", onclick: () => compareModal(x) }, "비교"),
          h("button", { type: "button", onclick: () => restoreModal(x) }, "되돌리기…"),
          h("button", { type: "button", onclick: () => guard(x.pinned ? "고정 해제" : "고정", async () => { await api("POST", `${src()}/snapshots/${x.id}/pin`, { pinned: !x.pinned }); saveModal(); }) }, x.pinned ? "고정 해제" : "고정"),
          h("button", { type: "button", class: "danger", onclick: () => removeSnapshot(x) }, "삭제"),
        )))) : h("p", { class: "muted" }, "저장 기록이 없습니다."),
    ],
    actions: [{ label: "닫기" }, { label: "저장", kind: "primary", disabled: allPinned, run: save }],
  });
  label.focus();
}

function removeSnapshot(x) {
  openModal({
    id: "snapshot-delete",
    title: "저장 기록 삭제",
    body: [h("p", {}, `"${x.label || x.id}"(${fmtTime(x.at)})를 지웁니다.`), h("p", { class: "muted" }, "TC JSON은 바뀌지 않습니다. 커밋해 둔 기록은 Git 이력에 남습니다.")],
    actions: [{ label: "취소", run: () => { saveModal(); return false; } }, { label: "삭제", kind: "danger", run: async () => {
      await guard("저장 기록 삭제", async () => { await api("DELETE", `${src()}/snapshots/${x.id}`); await loadTcs(); });
      saveModal();
      return false;
    } }],
  });
}

async function compareModal(x) {
  let d;
  try {
    d = await api("GET", `${src()}/snapshots/${x.id}/diff`);
  } catch (e) {
    say(`비교 실패: ${e.message}`, "err");
    return;
  }
  const none = !d.added.length && !d.removed.length && !d.changed.length;
  openModal({
    id: "snapshot-diff",
    title: `비교 · ${x.label || x.id} → 지금`,
    body: none ? h("p", {}, "저장 당시와 같습니다.") : [
      d.added.length ? [h("h3", {}, `그 뒤 추가된 TC ${d.added.length}`), h("ul", { class: "diff-list" }, d.added.map((id) => h("li", {}, id)))] : null,
      d.removed.length ? [h("h3", {}, `그 뒤 없어진 TC ${d.removed.length}`), h("ul", { class: "diff-list" }, d.removed.map((id) => h("li", {}, id)))] : null,
      d.changed.length ? [h("h3", {}, `바뀐 TC ${d.changed.length}`), d.changed.map((id) => [h("strong", {}, id),
        h("table", { class: "grid diff" },
          h("thead", {}, h("tr", {}, h("th", {}, "필드"), h("th", {}, "저장 당시"), h("th", {}, "지금"))),
          h("tbody", {}, d.fields[id].map((f) => h("tr", {}, h("td", {}, f.field), h("td", { class: "before" }, f.snapshot), h("td", { class: "after" }, f.current)))))])] : null,
    ],
    actions: [{ label: "목록으로", run: () => { saveModal(); return false; } }, { label: "닫기" }],
  });
}

async function restoreModal(x) {
  let plan;
  try {
    plan = await api("POST", `${src()}/snapshots/${x.id}/restore`, {});
  } catch (e) {
    say(`되돌리기 미리 보기 실패: ${e.message}`, "err");
    return;
  }
  const n = plan.restore.length + plan.rollback.length + plan.remove.length;
  const list = (title, ids) => ids.length ? [h("h3", {}, `${title} ${ids.length}`), h("ul", { class: "diff-list" }, ids.map((id) => h("li", {}, id)))] : null;
  openModal({
    id: "snapshot-restore",
    title: `되돌리기 · ${x.label || x.id}`,
    body: n === 0 ? h("p", {}, "저장 당시와 같아 바꿀 것이 없습니다.") : [
      h("p", {}, `로컬 JSON을 ${fmtTime(x.at)} 상태로 되돌립니다.`),
      h("p", { class: "muted" }, "시트에는 Preview → 적용으로 나갑니다. 지워지는 TC는 다음 Preview에 '시트 행 삭제 필요'로 보입니다. 되돌리기 전에 지금 상태를 먼저 저장해 두면 다시 돌아올 수 있습니다."),
      list("다시 생기는 TC", plan.restore),
      list("저장 당시 내용으로 바뀌는 TC", plan.rollback),
      list("지워지는 TC(저장 뒤 추가됨)", plan.remove),
    ],
    actions: [{ label: "취소", run: () => { saveModal(); return false; } }, { label: n ? `${n}개 되돌리기` : "바꿀 것 없음", kind: "danger", disabled: !n, run: () => guard("되돌리기", async () => {
      const r = await api("POST", `${src()}/snapshots/${x.id}/restore`, { apply: true, planId: plan.planId });
      const s = S.state.sources[S.source];
      workOrigins.set(s.key || s.sheet, `이번 세션 복원: ${x.label || x.id} (${x.id}.json)`);
      S.selected = null;
      markStale();
      await loadTcs();
      await loadState();
      return `${r.restore.length + r.rollback.length + r.remove.length}개 반영`;
    }) }],
  });
}
