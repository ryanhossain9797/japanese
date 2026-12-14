// Type options per category. Empty list = no type column for that category.
const TYPE_OPTIONS = {
  nouns: [],
  verbs: ["godan (う)", "ichidan (る)", "irregular"],
  adjectives: ["い-adjective", "な-adjective"],
};

let vocab = { nouns: [], verbs: [], adjectives: [] };
let category = "nouns";
let editingIndex = null;

const form = document.getElementById("entry-form");
const tbody = document.getElementById("entries");
const search = document.getElementById("search");
const cancelBtn = document.getElementById("cancel-edit");

async function load() {
  const res = await fetch("/api/vocabulary");
  vocab = await res.json();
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

function el(tag, text) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  return e;
}

function render() {
  const types = TYPE_OPTIONS[category];
  document.body.classList.toggle("no-type", types.length === 0);

  // Type dropdown for the form
  const select = form.elements.type;
  select.replaceChildren(...types.map((t) => new Option(t, t)));
  select.hidden = types.length === 0;

  const q = search.value.trim().toLowerCase();
  const rows = vocab[category]
    .map((entry, i) => ({ entry, i }))
    .filter(({ entry }) =>
      !q || [entry.word, entry.reading, entry.meaning, entry.notes]
        .some((f) => (f || "").toLowerCase().includes(q)));

  tbody.replaceChildren(...rows.map(({ entry, i }) => {
    const tr = el("tr");
    const word = el("td", entry.word);
    word.className = "word";
    word.lang = "ja";
    const reading = el("td", entry.reading);
    reading.lang = "ja";
    const type = el("td", entry.type);
    type.className = "type-col";
    const actions = el("td");
    actions.className = "actions";
    const edit = el("button", "Edit");
    edit.onclick = () => startEdit(i);
    const del = el("button", "Delete");
    del.onclick = () => remove(i);
    actions.append(edit, del);
    tr.append(word, reading, el("td", entry.meaning), type, el("td", entry.notes), actions);
    return tr;
  }));

  document.getElementById("empty").hidden = vocab[category].length > 0;
}

function resetForm() {
  editingIndex = null;
  form.reset();
  form.querySelector("button[type=submit]").textContent = "Add";
  cancelBtn.hidden = true;
}

function startEdit(i) {
  const entry = vocab[category][i];
  editingIndex = i;
  for (const key of ["word", "reading", "meaning", "notes"]) {
    form.elements[key].value = entry[key] || "";
  }
  if (entry.type) form.elements.type.value = entry.type;
  form.querySelector("button[type=submit]").textContent = "Save";
  cancelBtn.hidden = false;
  form.elements.word.focus();
}

async function remove(i) {
  if (!confirm(`Delete ${vocab[category][i].word}?`)) return;
  vocab[category].splice(i, 1);
  if (editingIndex !== null) resetForm();
  render();
  await save();
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = form.elements;
  const entry = {
    word: f.word.value.trim(),
    reading: f.reading.value.trim(),
    meaning: f.meaning.value.trim(),
    notes: f.notes.value.trim(),
  };
  if (TYPE_OPTIONS[category].length) entry.type = f.type.value;

  if (editingIndex === null) vocab[category].push(entry);
  else vocab[category][editingIndex] = entry;

  resetForm();
  render();
  f.word.focus();
  await save();
});

cancelBtn.onclick = resetForm;
search.oninput = render;

document.querySelectorAll(".tabs button").forEach((btn) => {
  btn.onclick = () => {
    document.querySelector(".tabs .active").classList.remove("active");
    btn.classList.add("active");
    category = btn.dataset.cat;
    resetForm();
    render();
  };
});

load();
