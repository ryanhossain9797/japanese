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
let editingIndex = null;
// "detailed" (all forms) or "basic" (word + te-form). Lives in ?view= in the URL.
let view = readView();
// Entries whose notes area is open (kept across re-renders).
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

async function load() {
  const res = await fetch("/api/vocabulary");
  // Fill in any category the file doesn't have yet (e.g. one just added).
  vocab = { ...emptyVocab(), ...(await res.json()) };
  // An edit in progress points at a row index that may have moved.
  if (editingIndex !== null) editingIndex = null, buildForm();
  renderSubtabs();
  render();
}

async function save() {
  const res = await fetch("/api/vocabulary", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(vocab),
  });
  if (!res.ok) alert("Saving failed — is the server running?");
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
        el("button", { type: "submit", className: "primary", textContent: editingIndex === null ? "Add" : "Save" }),
        editingIndex === null ? null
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
  const v = (name) => f[name].value.trim();
  const slot = (row, key) => {
    const inputs = slotInputs(row, key);
    return { romaji: inputs.romaji.value.trim(), ja: inputs.ja.value.trim() };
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
  editingIndex = null;
  buildForm();
}

function startEdit(i) {
  editingIndex = i;
  buildForm();
  fillForm(vocab[category][i]);
  form.elements["base.romaji"].focus();
  form.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const entry = readForm();
  if (editingIndex === null) vocab[category].push(entry);
  else {
    const old = vocab[category][editingIndex];
    if (expanded.delete(old)) expanded.add(entry);
    vocab[category][editingIndex] = entry;
  }
  resetForm();
  renderSubtabs();
  render();
  form.elements["base.romaji"].focus();
  await save();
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
    .map((entry, i) => ({ entry, i }))
    .filter(({ entry }) => !cfg.subtabs || entry.type === subtab[category])
    .filter(({ entry }) => matches(entry, q));

  const slotCell = (entry, row, { key, shared, groupStart }, rowSpan = 1) => {
    const val = slotValue(entry, row, key);
    const className = [key === "base" ? "base" : "", shared ? "shared" : "", groupStart ? "group-start" : ""].join(" ");
    return el("td", { className, ...(rowSpan > 1 && { rowSpan }) }, stacked(val?.romaji, val?.ja));
  };

  // Each entry is a plain row plus, if it has polite forms, a polite row.
  // Meaning, type and actions span both rows. Notes open in a full-width row below.
  const columnCount = 1 + (showType ? 1 : 0) + slotsOf(columns).length + 1;
  table.tBodies[0].replaceChildren(...rows.flatMap(({ entry, i }) => {
    const hasPolite = cfg.polite && entry.polite && view === "detailed";
    const span = hasPolite ? 2 : 1;

    const isOpen = () => expanded.has(entry);
    const notesRow = entry.notes
      ? el("tr", { className: "notes-row", hidden: !isOpen() },
          el("td", { colSpan: columnCount, textContent: entry.notes }))
      : null;
    const notesButton = el("button", {
      className: "notes-toggle",
      textContent: isOpen() ? "Notes ▾" : "Notes ▸",
      onclick: () => {
        if (isOpen()) expanded.delete(entry); else expanded.add(entry);
        notesRow.hidden = !isOpen();
        notesButton.textContent = isOpen() ? "Notes ▾" : "Notes ▸";
        fitTable();
      },
    });
    const plain = el("tr", { className: hasPolite ? "plain has-polite" : "plain" },
      el("td", { rowSpan: span, className: "meaning", textContent: entry.meaning }),
      showType ? el("td", { rowSpan: span, className: "muted", textContent: typeLabel(cfg, entry.type) }) : null,
      ...slotsOf(columns).map((s) => slotCell(entry, "plain", s, s.shared ? span : 1)),
      el("td", { rowSpan: span, className: "actions" },
        entry.notes ? notesButton : null,
        el("button", { textContent: "Edit", onclick: () => startEdit(i) }),
        el("button", { textContent: "Delete", onclick: () => remove(i) })));
    if (!hasPolite) return [plain, notesRow].filter(Boolean);
    const polite = el("tr", { className: "polite" },
      ...slotsOf(columns).filter((s) => isInRow("polite", s)).map((s) => slotCell(entry, "polite", s)));
    // Tag sits beside the polite present form, in its own space (not floated over it).
    const baseCell = polite.firstChild;
    baseCell.replaceChildren(el("div", { className: "with-tag" },
      ...baseCell.childNodes, el("span", { className: "polite-tag", textContent: "polite" })));
    return [plain, polite, notesRow].filter(Boolean);
  }));

  document.getElementById("empty").hidden = rows.length > 0;
  fitTable();
}

async function remove(i) {
  const entry = vocab[category][i];
  if (!confirm(`Delete ${entry.romaji || entry.ja}?`)) return;
  vocab[category].splice(i, 1);
  if (editingIndex !== null) resetForm();
  renderSubtabs();
  render();
  await save();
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
  editingIndex = null;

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
tabsEl.replaceChildren(...Object.entries(CATEGORIES).map(([cat, cfg]) => {
  const b = el("button", { textContent: cfg.label, onclick: () => go(cat) });
  b.dataset.cat = cat;
  return b;
}));

applyRoute();
applyView();
load();
