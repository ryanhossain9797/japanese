// ---- Category config ------------------------------------------------------
// Each entry is stored as:
//   { romaji, ja, meaning, type?, notes,
//     forms?:  { <slot>: { romaji, ja } },
//     polite?: { base: { romaji, ja }, <slot>: { romaji, ja } } }   // optional
// `romaji`/`ja` on the entry itself is the base (dictionary / present) form.
// Categories with polite: true get an optional second (polite) row.

const CATEGORIES = {
  // types: [value, label]. With subtabs: true, each type is its own sub-tab
  // (and the type comes from the sub-tab instead of a dropdown).
  nouns: {
    baseLabel: "Word",
    types: [],
    forms: [],
  },
  verbs: {
    baseLabel: "Present",
    types: [["ichidan", "Ichidan (る)"], ["godan", "Godan (う)"], ["irregular", "Irregular"]],
    subtabs: true,
    polite: true,
    forms: [
      ["negative", "Negative"],
      ["past", "Past"],
      ["pastNegative", "Past negative"],
      ["continuous", "Continuous"],
      ["continuousNegative", "Continuous negative"],
      ["pastContinuous", "Past continuous"],
      ["pastContinuousNegative", "Past continuous negative"],
    ],
  },
  adjectives: {
    baseLabel: "Present",
    types: [["i", "い-adjective"], ["na", "な-adjective"]],
    polite: true,
    forms: [
      ["negative", "Negative"],
      ["past", "Past"],
      ["pastNegative", "Past negative"],
    ],
  },
};

// ---- State ---------------------------------------------------------------

let vocab = { nouns: [], verbs: [], adjectives: [] };
let category = "nouns";
let editingIndex = null;
// Entries whose notes area is open (kept across re-renders).
const expanded = new Set();
// Selected sub-tab per category that has them, e.g. { verbs: "ichidan" }.
const subtab = Object.fromEntries(Object.entries(CATEGORIES)
  .filter(([, c]) => c.subtabs).map(([k, c]) => [k, c.types[0][0]]));

const form = document.getElementById("entry-form");
const table = document.getElementById("table");
const wrap = table.parentElement;
const search = document.getElementById("search");
const subtabsEl = document.getElementById("subtabs");

// Type dropdown/column only when the category has types and no sub-tabs.
const showTypeField = (cfg) => cfg.types.length > 0 && !cfg.subtabs;
const typeLabel = (cfg, value) => cfg.types.find(([v]) => v === value)?.[1] ?? value;

// ---- Persistence ---------------------------------------------------------

async function load() {
  const res = await fetch("/api/vocabulary");
  vocab = await res.json();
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

// Every conjugation slot of a category: the base (present) plus its forms.
const slots = (cfg) => [["base", cfg.baseLabel], ...cfg.forms];
// Form input name for a slot in the plain or polite row.
const inputName = (row, key) => row === "polite" ? `polite.${key}` : key === "base" ? "base" : `forms.${key}`;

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
    ...slots(cfg).map(([key, label]) =>
      stackedInputs(inputName(row, key), row === "plain" ? label : "", row === "plain" && key === "base")));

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
    cfg.polite ? slotRow("polite") : null,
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
  for (const row of cfg.polite ? ["plain", "polite"] : ["plain"]) {
    for (const [key] of slots(cfg)) {
      const val = slotValue(entry, row, key);
      f[`${inputName(row, key)}.romaji`].value = val?.romaji || "";
      f[`${inputName(row, key)}.ja`].value = val?.ja || "";
    }
  }
}

function readForm() {
  const f = form.elements;
  const v = (name) => f[name].value.trim();
  const slot = (row, key) => ({ romaji: v(`${inputName(row, key)}.romaji`), ja: v(`${inputName(row, key)}.ja`) });
  const entry = {
    romaji: v("base.romaji"),
    ja: v("base.ja"),
    meaning: v("meaning"),
    notes: v("notes"),
  };
  const cfg = CATEGORIES[category];
  if (cfg.subtabs) entry.type = subtab[category];
  else if (cfg.types.length) entry.type = f.type.value;
  if (cfg.forms.length) {
    entry.forms = {};
    for (const [key] of cfg.forms) entry.forms[key] = slot("plain", key);
  }
  if (cfg.polite) {
    const polite = Object.fromEntries(slots(cfg).map(([key]) => [key, slot("polite", key)]));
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

function render() {
  const cfg = CATEGORIES[category];

  table.tHead.replaceChildren(el("tr", {},
    el("th", { textContent: cfg.baseLabel }),
    el("th", { textContent: "Meaning" }),
    showTypeField(cfg) ? el("th", { textContent: "Type" }) : null,
    ...cfg.forms.map(([, label]) => el("th", { textContent: label })),
    el("th")));

  const q = search.value.trim().toLowerCase();
  const rows = vocab[category]
    .map((entry, i) => ({ entry, i }))
    .filter(({ entry }) => !cfg.subtabs || entry.type === subtab[category])
    .filter(({ entry }) => matches(entry, q));

  const slotCell = (entry, row, key) => {
    const val = slotValue(entry, row, key);
    return el("td", { className: key === "base" ? "base" : "" }, stacked(val?.romaji, val?.ja));
  };

  // Each entry is a plain row plus, if it has polite forms, a polite row.
  // Meaning, type and actions span both rows. Notes open in a full-width row below.
  const columnCount = 2 + (showTypeField(cfg) ? 1 : 0) + cfg.forms.length + 1;
  table.tBodies[0].replaceChildren(...rows.flatMap(({ entry, i }) => {
    const hasPolite = cfg.polite && entry.polite;
    const span = hasPolite ? 2 : 1;
    const [, ...formSlots] = slots(cfg);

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
      slotCell(entry, "plain", "base"),
      el("td", { rowSpan: span, textContent: entry.meaning }),
      showTypeField(cfg) ? el("td", { rowSpan: span, className: "muted", textContent: typeLabel(cfg, entry.type) }) : null,
      ...formSlots.map(([key]) => slotCell(entry, "plain", key)),
      el("td", { rowSpan: span, className: "actions" },
        entry.notes ? notesButton : null,
        el("button", { textContent: "Edit", onclick: () => startEdit(i) }),
        el("button", { textContent: "Delete", onclick: () => remove(i) })));
    if (!hasPolite) return [plain, notesRow].filter(Boolean);
    const polite = el("tr", { className: "polite" },
      ...slots(cfg).map(([key]) => slotCell(entry, "polite", key)));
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

function go(cat, sub) {
  const cfg = CATEGORIES[cat];
  location.hash = `vocabulary/${cat}` + (cfg.subtabs ? `/${sub ?? subtab[cat]}` : "");
}

function applyRoute() {
  const [, cat, sub] = location.hash.slice(1).split("/");
  const newCategory = CATEGORIES[cat] ? cat : "nouns";
  const cfg = CATEGORIES[newCategory];
  if (cfg.subtabs && cfg.types.some(([v]) => v === sub)) subtab[newCategory] = sub;

  category = newCategory;
  editingIndex = null;

  // Make the URL match what's shown (e.g. bare "/" → "#vocabulary/nouns"),
  // without adding a history entry.
  const canonical = `#vocabulary/${category}` + (cfg.subtabs ? `/${subtab[category]}` : "");
  if (location.hash !== canonical) history.replaceState(null, "", canonical);
  document.querySelectorAll(".tabs button").forEach((b) =>
    b.classList.toggle("active", b.dataset.cat === category));
  buildForm();
  renderSubtabs();
  render();
}

window.addEventListener("hashchange", applyRoute);

search.oninput = render;
document.getElementById("refresh").onclick = load;
document.querySelectorAll(".tabs button").forEach((btn) => {
  btn.onclick = () => go(btn.dataset.cat);
});

applyRoute();
load();
