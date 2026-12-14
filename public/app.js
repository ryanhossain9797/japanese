// ---- Category config ------------------------------------------------------
// Each entry is stored as:
//   { romaji, ja, meaning, type?, notes,
//     forms?:  { <slot>: { romaji, ja } },
//     polite?: { base: { romaji, ja }, <slot>: { romaji, ja } } }   // optional
// `romaji`/`ja` on the entry itself is the "base" slot (dictionary / present).
//
// `columns` lays out the conjugation slots left to right, in groups. A group
// with a label gets a header above its columns (e.g. Simple / Continuous).
// A `shared` group has one value for plain and polite (e.g. the te-form), so
// it has no polite input and its cell spans both rows.
// Categories with polite: true get an optional second (polite) row.

// The four tense/polarity columns, in build-up order. Each group that uses
// them only supplies its own storage keys.
const TENSES = ["Present", "Past", "Negative", "Past neg."];
const tenseSlots = (...keys) => keys.map((key, i) => [key, TENSES[i]]);

// Adding a category here is all it takes: its tab, form, table and storage
// all come from this.
const CATEGORIES = {
  // types: [value, label]. With subtabs: true, each type is its own sub-tab
  // (and the type comes from the sub-tab instead of a dropdown).
  nouns: {
    label: "Nouns",
    types: [],
    columns: [{ slots: [["base", "Word"]] }],
  },
  verbs: {
    label: "Verbs",
    types: [["ichidan", "Ichidan (る)"], ["godan", "Godan (う)"], ["irregular", "Irregular"]],
    subtabs: true,
    polite: true,
    columns: [
      { label: "Simple", slots: tenseSlots("base", "past", "negative", "pastNegative") },
      // The building block the continuous forms are made from: tabete + iru.
      { shared: true, slots: [["teForm", "te-form"]] },
      { label: "Continuous", slots: tenseSlots(
        "continuous", "pastContinuous", "continuousNegative", "pastContinuousNegative") },
    ],
  },
  adjectives: {
    label: "Adjectives",
    types: [["i", "い-adjective"], ["na", "な-adjective"]],
    polite: true,
    columns: [{ slots: tenseSlots("base", "past", "negative", "pastNegative") }],
  },
};

// Flat list of a category's slots, left to right:
//   { key, label, formLabel, shared, groupStart }
const slots = (cfg) => slotsOf(cfg.columns);
function slotsOf(columns) {
  return columns.flatMap((group, g) => group.slots.map(([key, label], j) => ({
    key,
    label,
    formLabel: group.label ? `${group.label} ${label.toLowerCase()}` : label,
    shared: !!group.shared,
    groupStart: g > 0 && j === 0,
  })));
}

// Rows an entry has: plain always, polite if the category has one.
const rowsOf = (cfg) => cfg.polite ? ["plain", "polite"] : ["plain"];
// Shared slots (the te-form) only exist in the plain row.
const isInRow = (row, slot) => row === "plain" || !slot.shared;
const rowSlots = (cfg, row) => slots(cfg).filter((s) => isInRow(row, s));

// ---- State ---------------------------------------------------------------

const emptyVocab = () => Object.fromEntries(Object.keys(CATEGORIES).map((k) => [k, []]));
let vocab = emptyVocab();
let category = Object.keys(CATEGORIES)[0];
// id of the word being edited in the form, or null when adding.
let editingId = null;
// "detailed" (all forms) or "basic" (word + te-form). Lives in ?view= in the URL.
let view = readView();
// ids of words whose notes area is open (kept across re-renders and reloads).
const expanded = new Set();
// Selected sub-tab per category that has them, e.g. { verbs: "ichidan" }.
const subtab = Object.fromEntries(Object.entries(CATEGORIES)
  .filter(([, c]) => c.subtabs).map(([k, c]) => [k, c.types[0][0]]));

const form = document.getElementById("entry-form");
const table = document.getElementById("table");
const wrap = table.parentElement;
const search = document.getElementById("search");
const tabsEl = document.getElementById("tabs");
const subtabsEl = document.getElementById("subtabs");

// Type dropdown/column only when the category has types and no sub-tabs.
const showTypeField = (cfg) => cfg.types.length > 0 && !cfg.subtabs;
const typeLabel = (cfg, value) => cfg.types.find(([v]) => v === value)?.[1] ?? value;

// ---- Persistence ---------------------------------------------------------

// Words are saved one at a time (see server.js). Each change sends the word
// as this page last saw it (`base`), so the server can refuse it if the word
// was changed somewhere else in the meantime, instead of overwriting.

async function api(method, path = "", body) {
  const res = await fetch(`/api/vocabulary${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { status: res.status });
  return data;
}

const findWord = (id) => vocab[category].find((e) => e.id === id);

// Fetch the latest words. The form is left alone, so nothing typed is lost.
async function load() {
  // Fill in any category the file doesn't have yet (e.g. one just added).
  vocab = { ...emptyVocab(), ...(await api("GET")) };
  // The word being edited was deleted elsewhere: keep the typed values, as a new word.
  if (editingId !== null && !findWord(editingId)) {
    editingId = null;
    rebuildFormKeepingValues();
  }
  renderSubtabs();
  render();
}

// Explain a failed save, then load the latest words.
async function saveFailed(err, what) {
  if (err.status === 409 && what === "moved") {
    alert("The word you dropped it next to was changed or deleted somewhere else, so it wasn't moved. The latest version is now shown.");
  } else if (err.status === 409) {
    alert(`This word was changed somewhere else since you loaded the page, so it wasn't ${what}.\n\n` +
      "The latest version is now shown." +
      (what === "saved" ? " What you typed is still in the form: save again to use it." : ""));
  } else if (err.status === 404) {
    alert(`This word was already deleted somewhere else, so it wasn't ${what}.`);
  } else {
    alert(`Couldn't save (${err.message}). Is the server running?`);
    return;
  }
  await load();
}

// ---- Helpers -------------------------------------------------------------

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children.filter((c) => c != null));
  return e;
}

// Romaji on top, Japanese (optional) smaller underneath.
function stacked(romaji, ja) {
  if (!romaji && !ja) return el("span", { className: "blank", textContent: "—" });
  return el("div", { className: "stack" },
    el("div", { className: "romaji", textContent: romaji || "" }),
    ja ? el("div", { className: "ja", lang: "ja", textContent: ja }) : null);
}

// Romaji input on top, Japanese input underneath (for the form).
function stackedInputs(name, label, required) {
  return el("label", { className: "slot" },
    el("span", { className: "slot-label", textContent: label }),
    el("input", { name: `${name}.romaji`, placeholder: "romaji", required }),
    el("input", { name: `${name}.ja`, placeholder: "日本語", lang: "ja", className: "ja-input" }));
}

// ---- Form ----------------------------------------------------------------

// Form input name for a slot in the plain or polite row.
const inputName = (row, key) => row === "polite" ? `polite.${key}` : key === "base" ? "base" : `forms.${key}`;
// The romaji and Japanese inputs of a slot in the current form.
const slotInputs = (row, key) => ({
  romaji: form.elements[`${inputName(row, key)}.romaji`],
  ja: form.elements[`${inputName(row, key)}.ja`],
});

function buildForm() {
  const cfg = CATEGORIES[category];
  const typeSelect = showTypeField(cfg)
    ? el("label", { className: "field" },
        el("span", { className: "slot-label", textContent: "Type" }),
        el("select", { name: "type" }, ...cfg.types.map(([v, label]) => new Option(label, v))))
    : null;

  // Conjugation grid: a Plain row (present required) and, if the category has
  // one, an optional Polite row. Columns line up with the table.
  const cols = `${cfg.polite ? "auto " : ""}repeat(${slots(cfg).length}, minmax(0, 1fr))`;
  const slotRow = (row) => el("div", { className: `form-row forms-row ${row}-row`, style: `grid-template-columns: ${cols}` },
    cfg.polite ? el("span", { className: "row-label", textContent: row === "plain" ? "Plain" : "Polite" }) : null,
    ...slots(cfg).map((s) =>
      !isInRow(row, s)
        ? el("span", { className: "slot-placeholder" }) // keeps the columns lined up
        : stackedInputs(inputName(row, s.key), row === "plain" ? s.formLabel : "", row === "plain" && s.key === "base")));

  form.replaceChildren(
    el("div", { className: "form-row main-row" },
      el("label", { className: "field grow" },
        el("span", { className: "slot-label", textContent: "Meaning" }),
        el("input", { name: "meaning", placeholder: "English meaning", required: true })),
      typeSelect,
      el("div", { className: "buttons" },
        el("button", { type: "submit", className: "primary", textContent: editingId === null ? "Add" : "Save" }),
        editingId === null ? null
          : el("button", { type: "button", textContent: "Cancel", onclick: resetForm }))),
    slotRow("plain"),
    ...rowsOf(cfg).slice(1).map(slotRow),
    el("label", { className: "field notes-field" },
      el("span", { className: "slot-label", textContent: "Notes" }),
      el("textarea", { name: "notes", rows: 2, placeholder: "Notes, example sentences…" })),
  );
}

// The { romaji, ja } stored for a slot of an entry, in the plain or polite row.
function slotValue(entry, row, key) {
  if (row === "polite") return entry.polite?.[key];
  return key === "base" ? { romaji: entry.romaji, ja: entry.ja } : entry.forms?.[key];
}

function fillForm(entry) {
  const f = form.elements;
  const cfg = CATEGORIES[category];
  f.meaning.value = entry.meaning || "";
  f.notes.value = entry.notes || "";
  if (f.type && entry.type) f.type.value = entry.type;
  for (const row of rowsOf(cfg)) {
    for (const { key } of rowSlots(cfg, row)) {
      const val = slotValue(entry, row, key);
      const inputs = slotInputs(row, key);
      inputs.romaji.value = val?.romaji || "";
      inputs.ja.value = val?.ja || "";
    }
  }
}

function readForm() {
  const f = form.elements;
  // Everything is stored lowercase (no effect on kana/kanji).
  const clean = (input) => input.value.trim().toLowerCase();
  const v = (name) => clean(f[name]);
  const slot = (row, key) => {
    const inputs = slotInputs(row, key);
    return { romaji: clean(inputs.romaji), ja: clean(inputs.ja) };
  };
  const entry = {
    romaji: v("base.romaji"),
    ja: v("base.ja"),
    meaning: v("meaning"),
    notes: v("notes"),
  };
  const cfg = CATEGORIES[category];
  if (cfg.subtabs) entry.type = subtab[category];
  else if (cfg.types.length) entry.type = f.type.value;
  const formSlots = rowSlots(cfg, "plain").filter((s) => s.key !== "base");
  if (formSlots.length) {
    entry.forms = {};
    for (const { key } of formSlots) entry.forms[key] = slot("plain", key);
  }
  if (cfg.polite) {
    const polite = Object.fromEntries(rowSlots(cfg, "polite").map(({ key }) => [key, slot("polite", key)]));
    // Polite is optional: only keep it if something was filled in.
    if (Object.values(polite).some((s) => s.romaji || s.ja)) entry.polite = polite;
  }
  return entry;
}

function resetForm() {
  editingId = null;
  buildForm();
}

// Rebuild the form (e.g. Save → Add) without losing what's typed in it.
function rebuildFormKeepingValues() {
  const values = [...form.elements].filter((e) => e.name).map((e) => [e.name, e.value]);
  buildForm();
  for (const [name, value] of values) if (form.elements[name]) form.elements[name].value = value;
}

function startEdit(id) {
  editingId = id;
  buildForm();
  fillForm(findWord(id));
  form.elements["base.romaji"].focus();
  form.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const entry = readForm();
  try {
    if (editingId === null) {
      vocab[category].push(await api("POST", `/${category}`, { entry }));
    } else {
      const base = findWord(editingId);
      const saved = await api("PUT", `/${category}/${editingId}`, { base, entry });
      vocab[category][vocab[category].indexOf(base)] = saved;
    }
  } catch (err) {
    return saveFailed(err, "saved");
  }
  resetForm();
  renderSubtabs();
  render();
  form.elements["base.romaji"].focus();
});

// ---- Table ---------------------------------------------------------------

function matches(entry, q) {
  if (!q) return true;
  const fields = [entry.romaji, entry.ja, entry.meaning, entry.notes,
    ...[...Object.values(entry.forms || {}), ...Object.values(entry.polite || {})]
      .flatMap((s) => [s.romaji, s.ja])];
  return fields.some((f) => (f || "").toLowerCase().includes(q));
}

// The columns the table shows. Basic view keeps just the word and, for verbs,
// the te-form; detailed shows every group.
function tableColumns(cfg) {
  if (view === "detailed") return cfg.columns;
  const hasTe = slots(cfg).some((s) => s.key === "teForm");
  return [
    { slots: [["base", "Word"]] },
    ...(hasTe ? [{ shared: true, slots: [["teForm", "te-form"]] }] : []),
  ];
}

function render() {
  const cfg = CATEGORIES[category];
  const columns = tableColumns(cfg);
  const showType = showTypeField(cfg) && view === "detailed";

  // Header: Meaning, Type?, the slots, actions. Labelled groups (Simple /
  // Continuous) get a second header row; everything else spans both.
  const hasGroups = columns.some((g) => g.label);
  const span2 = hasGroups ? 2 : 1;
  const top = el("tr", {},
    el("th", { rowSpan: span2, className: "handle" }),
    el("th", { rowSpan: span2, textContent: "Meaning" }),
    showType ? el("th", { rowSpan: span2, textContent: "Type" }) : null,
    ...columns.flatMap((g, gi) => {
      const cls = (j) => [gi > 0 && j === 0 ? "group-start" : "", g.shared ? "shared" : ""].join(" ");
      return hasGroups && g.label
        ? [el("th", { colSpan: g.slots.length, className: `group ${cls(0)}`, textContent: g.label })]
        : g.slots.map(([, label], j) => el("th", { rowSpan: span2, className: cls(j), textContent: label }));
    }),
    el("th", { rowSpan: span2 }));
  const sub = hasGroups
    ? el("tr", {}, ...columns.flatMap((g, gi) => g.label
        ? g.slots.map(([, label], j) => el("th", { className: gi > 0 && j === 0 ? "group-start" : "", textContent: label }))
        : []))
    : null;
  table.tHead.replaceChildren(...[top, sub].filter(Boolean));

  const q = search.value.trim().toLowerCase();
  const rows = vocab[category]
    .map((entry) => ({ entry }))
    .filter(({ entry }) => !cfg.subtabs || entry.type === subtab[category])
    .filter(({ entry }) => matches(entry, q));

  const slotCell = (entry, row, { key, shared, groupStart }, rowSpan = 1) => {
    const val = slotValue(entry, row, key);
    const className = [key === "base" ? "base" : "", shared ? "shared" : "", groupStart ? "group-start" : ""].join(" ");
    return el("td", { className, ...(rowSpan > 1 && { rowSpan }) }, stacked(val?.romaji, val?.ja));
  };

  // Each word is its own <tbody> (so it can be dragged as one): a plain row,
  // a polite row if it has polite forms, and a notes row. Handle, meaning,
  // type and actions span the plain and polite rows.
  const columnCount = 2 + (showType ? 1 : 0) + slotsOf(columns).length + 1;
  for (const body of [...table.tBodies]) body.remove();
  table.append(...rows.map(({ entry }) => {
    const hasPolite = cfg.polite && entry.polite && view === "detailed";
    const span = hasPolite ? 2 : 1;

    const isOpen = () => expanded.has(entry.id);
    const notesRow = entry.notes
      ? el("tr", { className: "notes-row", hidden: !isOpen() },
          el("td", { colSpan: columnCount, textContent: entry.notes }))
      : null;
    const notesButton = el("button", {
      className: "notes-toggle",
      textContent: isOpen() ? "Notes ▾" : "Notes ▸",
      onclick: () => {
        if (isOpen()) expanded.delete(entry.id); else expanded.add(entry.id);
        notesRow.hidden = !isOpen();
        notesButton.textContent = isOpen() ? "Notes ▾" : "Notes ▸";
        fitTable();
      },
    });
    const plain = el("tr", { className: hasPolite ? "plain has-polite" : "plain" },
      el("td", { rowSpan: span, className: "handle", draggable: true, title: "Drag to reorder", textContent: "⠿" }),
      el("td", { rowSpan: span, className: "meaning", textContent: entry.meaning }),
      showType ? el("td", { rowSpan: span, className: "muted", textContent: typeLabel(cfg, entry.type) }) : null,
      ...slotsOf(columns).map((s) => slotCell(entry, "plain", s, s.shared ? span : 1)),
      el("td", { rowSpan: span, className: "actions" },
        entry.notes ? notesButton : null,
        el("button", { textContent: "Edit", onclick: () => startEdit(entry.id) }),
        el("button", { textContent: "Delete", onclick: () => remove(entry.id) })));
    const wordBody = (...trs) => {
      const body = el("tbody", { className: "word" }, ...trs.filter(Boolean));
      body.dataset.id = entry.id;
      return body;
    };
    if (!hasPolite) return wordBody(plain, notesRow);
    const polite = el("tr", { className: "polite" },
      ...slotsOf(columns).filter((s) => isInRow("polite", s)).map((s) => slotCell(entry, "polite", s)));
    // Tag sits beside the polite present form, in its own space (not floated over it).
    const baseCell = polite.firstChild;
    baseCell.replaceChildren(el("div", { className: "with-tag" },
      ...baseCell.childNodes, el("span", { className: "polite-tag", textContent: "polite" })));
    return wordBody(plain, polite, notesRow);
  }));

  document.getElementById("empty").hidden = rows.length > 0;
  fitTable();
}

async function remove(id) {
  const base = findWord(id);
  if (!confirm(`Delete ${base.romaji || base.ja}?`)) return;
  try {
    await api("DELETE", `/${category}/${id}`, { base });
  } catch (err) {
    return saveFailed(err, "deleted");
  }
  vocab[category].splice(vocab[category].indexOf(base), 1);
  expanded.delete(id);
  if (editingId === id) resetForm();
  renderSubtabs();
  render();
}

// Text never wraps; if the table is wider than the screen, shrink its font
// (padding is in em, so everything scales together) until it fits.
const BASE_FONT = 16;
const MIN_FONT = 8;
function fitTable() {
  let size = BASE_FONT;
  table.style.fontSize = size + "px";
  for (let i = 0; i < 4 && table.scrollWidth > wrap.clientWidth && size > MIN_FONT; i++) {
    size = Math.max(MIN_FONT, size * (wrap.clientWidth / table.scrollWidth));
    table.style.fontSize = size + "px";
  }
}
new ResizeObserver(fitTable).observe(wrap);

// ---- Reordering: drag a word by its ⠿ handle ------------------------------

const dropLine = el("div", { className: "drop-line", hidden: true });
wrap.append(dropLine);
let drag = null; // { id, target: <id>, where: "before" | "after" }

function endDrag() {
  table.querySelector("tbody.dragging")?.classList.remove("dragging");
  dropLine.hidden = true;
  drag = null;
}

table.addEventListener("dragstart", (e) => {
  const body = e.target.closest?.(".handle")?.closest("tbody.word");
  if (!body) return;
  drag = { id: body.dataset.id };
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", drag.id);
  e.dataTransfer.setDragImage(body, 0, 0); // drag the whole word, not just the handle
  body.classList.add("dragging");
});

table.addEventListener("dragover", (e) => {
  if (!drag) return;
  const body = e.target.closest("tbody.word");
  if (!body || body.dataset.id === drag.id) return void (dropLine.hidden = true);
  e.preventDefault();
  const box = body.getBoundingClientRect();
  drag.where = e.clientY < box.top + box.height / 2 ? "before" : "after";
  drag.target = body.dataset.id;
  // Show a line at the top or bottom edge of the word it'll land next to.
  const y = (drag.where === "before" ? box.top : box.bottom) - wrap.getBoundingClientRect().top;
  dropLine.style.top = `${y - 1}px`;
  dropLine.hidden = false;
});

table.addEventListener("drop", (e) => {
  if (!drag?.target || dropLine.hidden) return endDrag();
  e.preventDefault();
  const { id, where, target } = drag;
  endDrag();
  move(id, where, target);
});

table.addEventListener("dragend", endDrag);

async function move(id, where, target) {
  try {
    vocab[category] = await api("POST", `/${category}/${id}/move`, { [where]: target });
  } catch (err) {
    return saveFailed(err, "moved");
  }
  render();
}

// ---- Wiring --------------------------------------------------------------

function renderSubtabs() {
  const cfg = CATEGORIES[category];
  subtabsEl.hidden = !cfg.subtabs;
  if (!cfg.subtabs) return subtabsEl.replaceChildren();
  subtabsEl.replaceChildren(...cfg.types.map(([value, label]) => {
    const count = vocab[category].filter((e) => e.type === value).length;
    return el("button", {
      className: value === subtab[category] ? "active" : "",
      onclick: () => go(category, value),
    }, label, el("span", { className: "count", textContent: count }));
  }));
}

// ---- Routing: the URL hash says where you are ----------------------------
// e.g. #vocabulary/verbs/godan — so reloading (or sharing the link) keeps the tab.

// The hash for a category (and sub-tab, if it has them), without the "#".
function routeFor(cat, sub = subtab[cat]) {
  return `vocabulary/${cat}` + (CATEGORIES[cat].subtabs ? `/${sub}` : "");
}

function go(cat, sub) {
  location.hash = routeFor(cat, sub);
}

function applyRoute() {
  const [, cat, sub] = location.hash.slice(1).split("/");
  const newCategory = CATEGORIES[cat] ? cat : Object.keys(CATEGORIES)[0];
  const cfg = CATEGORIES[newCategory];
  if (cfg.subtabs && cfg.types.some(([v]) => v === sub)) subtab[newCategory] = sub;

  category = newCategory;
  editingId = null;

  // Make the URL match what's shown (e.g. bare "/" → "#vocabulary/nouns"),
  // without adding a history entry.
  const canonical = `#${routeFor(category)}`;
  if (location.hash !== canonical) history.replaceState(null, "", canonical);
  tabsEl.querySelectorAll("button").forEach((b) =>
    b.classList.toggle("active", b.dataset.cat === category));
  buildForm();
  renderSubtabs();
  render();
}

window.addEventListener("hashchange", applyRoute);

// ---- View toggle: ?view=basic (detailed is the default, so it's left out) --

function readView() {
  return new URLSearchParams(location.search).get("view") === "basic" ? "basic" : "detailed";
}

function setView(v) {
  const url = new URL(location.href);
  if (v === "basic") url.searchParams.set("view", "basic");
  else url.searchParams.delete("view");
  history.pushState(null, "", url);
  applyView();
}

function applyView() {
  view = readView();
  document.querySelectorAll("#view-toggle button").forEach((b) =>
    b.classList.toggle("active", b.dataset.view === view));
  render();
}

// Back/forward across a view change (hash changes are handled above).
window.addEventListener("popstate", applyView);
document.querySelectorAll("#view-toggle button").forEach((b) => {
  b.onclick = () => b.dataset.view !== view && setView(b.dataset.view);
});

search.oninput = render;
document.getElementById("refresh").onclick = load;
// Coming back to this tab or window: pick up changes made elsewhere.
window.addEventListener("focus", load);
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && load());
tabsEl.replaceChildren(...Object.entries(CATEGORIES).map(([cat, cfg]) => {
  const b = el("button", { textContent: cfg.label, onclick: () => go(cat) });
  b.dataset.cat = cat;
  return b;
}));

applyRoute();
applyView();
load();
