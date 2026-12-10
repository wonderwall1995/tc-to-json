// tc-to-json local workbench. Plain ES module, no build. All sheet/JSON text goes in via textContent.
const TOKEN = document.querySelector('meta[name="tc2j-token"]').content;

const S = {
  state: null,
  source: 0,
  tcs: [],
  issues: [],
  selected: null,
  tab: "json",
  preview: new Map(), // source index -> preview response
  stale: new Set(), // source indexes whose preview no longer matches local JSON
};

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

async function api(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { "x-tc2j-token": TOKEN, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({ error: `응답을 읽지 못함 (${res.status})` }));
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
    await fn();
    say(`${label} 완료`, "ok");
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
function showView(name) {
  for (const b of document.querySelectorAll("#views button")) b.classList.toggle("on", b.dataset.view === name);
  for (const v of document.querySelectorAll(".view")) v.classList.toggle("on", v.id === `view-${name}`);
  if (name === "sources") renderSources();
  if (name === "preview") renderPreview();
}

async function loadState() {
  S.state = await api("GET", "/state");
  const sel = $("source");
  fill(sel, ...S.state.sources.map((s) => h("option", { value: s.index }, `${s.label} (${s.sheet})`)));
  sel.value = String(S.source);
}

async function loadTcs() {
  const data = await api("GET", `${src()}/tcs`);
  S.tcs = data.tcs;
  S.issues = data.issues;
  if (S.selected && !S.tcs.some((t) => t.id === S.selected)) S.selected = null;
  renderRows();
  renderDetail();
}

// ---------- rows ----------
function renderRows() {
  const q = $("filter").value.trim().toLowerCase();
  const tcs = S.tcs.filter((tc) => !q || tc.id.toLowerCase().includes(q) || Object.values(tc.fields).some((v) => v.toLowerCase().includes(q)));
  const cols = columnsFor(S.tcs);
  const exec = new Set(S.state.executionColumns);
  $("row-count").textContent = `${tcs.length} / ${S.tcs.length}개`;
  fill($("rows"),
    h("thead", {}, h("tr", {}, h("th", {}, "Rev"), cols.map((c) => h("th", { class: exec.has(c) ? "exec" : "" }, c)))),
    h(
      "tbody",
      {},
      tcs.map((tc) =>
        h(
          "tr",
          { class: tc.id === S.selected ? "sel" : "", onclick: () => select(tc.id) },
          h("td", { class: "muted" }, tc.revision ? `r${tc.revision.rev}` : "-"),
          cols.map((c) => h("td", { title: tc.fields[c] ?? "" }, tc.fields[c] ?? "")),
        ),
      ),
    ),
  );
  fill($("row-issues"), ...S.issues.map((i) => h("li", {}, i)));
}

function select(id, tab) {
  S.selected = id;
  if (tab) S.tab = tab;
  renderRows();
  renderDetail();
}

// ---------- detail ----------
function renderDetail() {
  const box = $("detail");
  const tc = S.tcs.find((t) => t.id === S.selected);
  if (!tc) {
    fill(box, h("p", { class: "muted" }, "행을 고르면 JSON·편집·이력이 여기에 나옵니다."));
    return;
  }
  const tabs = [
    ["json", "JSON"],
    ["view", "펼친 보기"],
    ["edit", "편집"],
    ["history", "이력"],
  ];
  const body = h("div", { class: "detail-body" });
  fill(box,
    h("div", { class: "detail-head" }, h("strong", {}, tc.id), h("span", { class: "muted" }, ` data/…/tcs/${tc.file}`), tc.revision ? h("span", { class: "badge" }, `r${tc.revision.rev}`) : h("span", { class: "badge dim" }, "이력 없음")),
    h("div", { class: "tabs" }, tabs.map(([k, label]) => h("button", { class: S.tab === k ? "on" : "", onclick: () => { S.tab = k; renderDetail(); } }, label))),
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
  const del = h("button", { type: "button", class: "danger", onclick: () => {
    if (!confirm(`${tc.id}의 JSON 파일을 지울까요? 시트 행은 지우지 않습니다.`)) return;
    guard(`${tc.id} 삭제`, async () => {
      await api("DELETE", `${src()}/tcs/${enc(tc.id)}`);
      S.selected = null;
      markStale();
      await loadTcs();
    });
  } }, "JSON 삭제");
  body.append(
    h("p", { class: "muted" }, "저장은 로컬 JSON만 바꿉니다. 시트에는 Preview → 적용으로 나갑니다."),
    h("div", { class: "toolbar" }, save, toggle, del),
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
  out.append(h("p", { class: "muted" }, `실행 값 열(${data.executionColumns.join(", ") || "없음"})은 Revision을 올리지 않고 복원해도 지금 값이 유지됩니다.`), data.revisions.length ? list : h("p", {}, "아직 이력이 없습니다. 적용(sync)하면 기록됩니다."));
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
  applyBtn.disabled = stale || p.blockers.length > 0 || nothing;
  const onlyChanged = h("input", { type: "checkbox", checked: true });
  const grid = h("div", { class: "table-wrap" });
  const drawGrid = () => fill(grid, previewGrid(p, onlyChanged.checked));
  onlyChanged.addEventListener("change", drawGrid);
  drawGrid();

  fill(box,
    stale ? h("div", { class: "banner warn" }, "Preview 이후 JSON이 바뀌었습니다. 적용하려면 다시 Preview하세요.") : null,
    p.blockers.length ? h("div", { class: "banner err" }, h("strong", {}, "차단: "), p.blockers.join(" / ")) : null,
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
  fill(box,
    h("p", { class: "muted" }, `공급자: ${S.state.provider === "sheets" ? "Google Sheets" : "로컬 파일(시험용)"} · ID 열 "${S.state.idColumn}" · 축 ${S.state.axes.join(", ") || "없음"} · 실행 값 열 ${S.state.executionColumns.join(", ") || "없음"}`),
    ...S.state.sources.map((s) => {
      const p = S.preview.get(s.index);
      return h("div", { class: "card" },
        h("div", { class: "card-head" }, h("strong", {}, s.label), h("span", { class: "muted" }, ` 탭 "${s.sheet}"${s.spreadsheetId ? ` · 파일 ${s.spreadsheetId}` : " · 기본 파일"}`)),
        h("div", {}, `JSON TC ${s.tcCount}개 · 마지막 적용 ${s.syncedAt ? new Date(s.syncedAt).toLocaleString() : "없음"}`),
        p
          ? h("div", {}, "헤더: ",
              p.header.missing.length ? h("span", { class: "warn" }, `설정에 있으나 시트에 없는 열 ${p.header.missing.join(", ")} (CLI init으로 추가)`) : h("span", { class: "ok" }, "설정 열 모두 있음"),
              p.header.unknown.length ? h("span", { class: "muted" }, ` · 설정에 없는 시트 열 ${p.header.unknown.join(", ")}`) : null)
          : h("div", { class: "muted" }, "헤더 상태는 이 탭을 Preview하면 보입니다."),
        s.issues.length ? h("ul", { class: "issues" }, s.issues.map((i) => h("li", {}, i))) : null,
        h("div", { class: "toolbar" }, h("button", { onclick: () => { switchSource(s.index); showView("rows"); } }, "행 보기"), h("button", { onclick: () => { switchSource(s.index); showView("preview"); } }, "Preview로")),
      );
    }),
    h("p", { class: "muted" }, "탭 추가·헤더 준비는 아직 CLI(init)로 합니다. 다음 단계에서 이 화면에 붙입니다."),
  );
}

async function switchSource(i) {
  S.source = Number(i);
  S.selected = null;
  $("source").value = String(S.source);
  await guard("TC 불러오기", loadTcs);
  renderPreview();
}

// ---------- wiring ----------
$("views").addEventListener("click", (e) => {
  const v = e.target.closest("button")?.dataset.view;
  if (v) showView(v);
});
$("source").addEventListener("change", (e) => switchSource(e.target.value));
$("filter").addEventListener("input", renderRows);
$("new-tc").addEventListener("click", () => {
  const id = prompt("새 TC ID");
  if (!id) return;
  guard(`${id} 만들기`, async () => {
    await api("POST", `${src()}/tcs`, { id: id.trim(), fields: {} });
    markStale();
    await loadTcs();
    select(id.trim(), "edit");
  });
});
$("run-preview").addEventListener("click", () => guard("시트 읽고 Preview", async () => {
  const p = await api("POST", `${src()}/preview`);
  S.preview.set(S.source, p);
  S.stale.delete(S.source);
  renderPreview();
}));
$("apply").addEventListener("click", () => {
  const p = S.preview.get(S.source);
  if (!p) return;
  const c = p.counts;
  if (!confirm(`적용할까요?\n시트 수정 ${c.sheetUpdate} · 시트 추가 ${c.sheetAdd} · JSON 쓰기 ${c.jsonWrite} · JSON 삭제 ${c.jsonDelete}\n충돌·보류 TC는 손대지 않습니다.`)) return;
  guard("적용", async () => {
    const r = await api("POST", `${src()}/apply`, { planId: p.planId });
    S.preview.delete(S.source);
    fill($("preview"),
      h("div", { class: "banner ok" }, `적용 완료. 새 Revision ${r.revisions.length}개${r.revisions.length ? `: ${r.revisions.map((x) => `${x.id} r${x.rev}`).join(", ")}` : ""}${r.conflicts || r.held ? ` · 충돌 ${r.conflicts}, 보류 ${r.held}은 그대로` : ""}`),
    );
    $("apply").disabled = true;
    await loadState();
    await loadTcs();
  });
});

guard("불러오기", async () => {
  await loadState();
  await loadTcs();
});
