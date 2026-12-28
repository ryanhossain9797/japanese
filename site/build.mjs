// Builds the read-only site: one static page for GitHub Pages.
//
// This is a deliberately separate second frontend, free to diverge from the
// editing app in public/. It shares only the data and the algorithms
// (public/conjugate.js), never the app's code, layout or styles.
//
//   node site/build.mjs [outDir]     (default: _site)
//
// Each word shows only its dictionary form and meaning. Expanding it shows the
// notes and the other forms, blurred: clicking a form plays the rule that
// builds it (site/reveal.js) and then shows it. No dependencies.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const ROOT = join(import.meta.dirname, "..");
const OUT = process.argv[2] || join(ROOT, "_site");

// conjugate.js is a browser script that sets globalThis.conjugate.
const sandbox = {};
sandbox.globalThis = sandbox;
vm.runInNewContext(readFileSync(join(ROOT, "public", "conjugate.js"), "utf8"), sandbox);
const conjugate = sandbox.conjugate;

const vocab = JSON.parse(readFileSync(join(ROOT, "data", "vocabulary.json"), "utf8"));

// Anything that would make the page silently wrong or incomplete. The build
// fails on these (so the deploy does too) instead of publishing a gap.
const problems = [];

// ---- Derivations -------------------------------------------------------------
// How each form is reached: which form it's built from, and the rule.
// `explain` names a rule from conjugate()'s explanation (so exceptions like
// iku's itte come through); `rule` is fixed text. "word" is the dictionary form.

const VERB = {
  "plain.teForm":                 { from: "word", explain: "te-form" },
  "plain.past":                   { from: "plain.teForm", explain: "past" },
  "plain.negative":               { from: "word", explain: "negative" },
  "plain.pastNegative":           { from: "plain.negative", explain: "past negative" },
  "polite.base":                  { from: "word", explain: "polite" },
  "polite.past":                  { from: "polite.base", rule: "masu → mashita" },
  "polite.negative":              { from: "polite.base", rule: "masu → masen" },
  "polite.pastNegative":          { from: "polite.negative", rule: "masen → masen deshita" },
  "plain.continuous":             { from: "plain.teForm", rule: "te-form + iru" },
  "plain.pastContinuous":         { from: "plain.continuous", rule: "iru → ita (iru changes like an ichidan verb)" },
  "plain.continuousNegative":     { from: "plain.continuous", rule: "iru → inai" },
  "plain.pastContinuousNegative": { from: "plain.continuousNegative", rule: "inai → inakatta" },
  "polite.continuous":            { from: "plain.teForm", rule: "te-form + imasu" },
  "polite.pastContinuous":        { from: "polite.continuous", rule: "imasu → imashita" },
  "polite.continuousNegative":    { from: "polite.continuous", rule: "imasu → imasen" },
  "polite.pastContinuousNegative":{ from: "polite.continuousNegative", rule: "imasen → imasen deshita" },
};

const I_ADJ = {
  "plain.past":          { from: "word", explain: "past" },
  "plain.negative":      { from: "word", explain: "negative" },
  "plain.pastNegative":  { from: "plain.negative", explain: "past negative" },
  "plain.teForm":        { from: "word", explain: "te-form" },
  "plain.teFormNegative": { from: "plain.negative", explain: "te-form negative" },
  "polite.base":         { from: "word", rule: "add desu" },
  "polite.past":         { from: "plain.past", rule: "add desu" },
  "polite.negative":     { from: "plain.negative", rule: "add desu" },
  "polite.pastNegative": { from: "plain.pastNegative", rule: "add desu" },
};

const NA_ADJ = {
  "plain.past":          { from: "word", explain: "past" },
  "plain.negative":      { from: "word", explain: "negative" },
  "plain.pastNegative":  { from: "plain.negative", explain: "past negative" },
  "plain.teForm":        { from: "word", explain: "te-form" },
  "plain.teFormNegative": { from: "plain.negative", explain: "te-form negative" },
  "polite.base":         { from: "word", rule: "add desu" },
  "polite.past":         { from: "word", rule: "add deshita" },
  "polite.negative":     { from: "word", rule: "add ja arimasen" },
  "polite.pastNegative": { from: "polite.negative", rule: "add deshita" },
};

// ---- Layout --------------------------------------------------------------------
// The grid of forms under an expanded word: rows of [label, slot per tense].
// null is an empty cell; "word" is the dictionary form, shown unblurred.

const TENSES = ["Present", "Past", "Negative", "Past neg."];

const CATEGORIES = [
  { key: "nouns", label: "Nouns", groups: [[null, null]] },
  {
    key: "verbs", label: "Verbs",
    groups: [["ichidan", "Ichidan (る)"], ["godan", "Godan (う)"], ["irregular", "Irregular"]],
    derive: () => VERB,
    grid: [
      ["Plain", "word", "plain.past", "plain.negative", "plain.pastNegative"],
      ["Polite", "polite.base", "polite.past", "polite.negative", "polite.pastNegative"],
      ["te-form", "plain.teForm", null, null, null],
      ["Continuous", "plain.continuous", "plain.pastContinuous", "plain.continuousNegative", "plain.pastContinuousNegative"],
      ["Cont. polite", "polite.continuous", "polite.pastContinuous", "polite.continuousNegative", "polite.pastContinuousNegative"],
    ],
  },
  {
    key: "adjectives", label: "Adjectives",
    groups: [["i", "い-adjectives"], ["na", "な-adjectives"]],
    derive: (type) => (type === "na" ? NA_ADJ : I_ADJ),
    grid: [
      ["Plain", "word", "plain.past", "plain.negative", "plain.pastNegative"],
      ["Polite", "polite.base", "polite.past", "polite.negative", "polite.pastNegative"],
      ["te-form", "plain.teForm", null, "plain.teFormNegative", null],
    ],
  },
  { key: "particles", label: "Particles", groups: [[null, null]] },
  { key: "conjunctions", label: "Conjunctions", groups: [[null, null]] },
  { key: "questions", label: "Question words", groups: [[null, null]] },
  { key: "kosoado", label: "Ko-so-a-do", groups: [[null, null]] },
  { key: "counters", label: "Counters", groups: [[null, null]] },
  { key: "adverbs", label: "Adverbs", groups: [[null, null]] },
];

// ---- HTML ----------------------------------------------------------------------

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const formText = (p) =>
  `<span class="r">${esc(p.romaji)}</span>${p.ja ? `<span class="j" lang="ja">${esc(p.ja)}</span>` : ""}`;

// One cell of the grid: the dictionary form as is, or a blurred form button
// carrying what reveal.js needs to animate it. The button has the same layout
// blurred, animating and revealed (rule on top, then romaji, then Japanese),
// so it never changes size or shape.
function cell(entry, forms, derive, slot) {
  if (slot === null) return `<td></td>`;
  const value = (s) => (s === "word" ? entry : forms[s.split(".")[0]][s.split(".")[1]]);
  if (slot === "word") return `<td><div class="form word-form">${formText(entry)}</div></td>`;
  const how = derive[slot];
  const from = value(how.from);
  const to = value(slot);
  let rule = how.rule;
  if (how.explain) {
    rule = forms.explain.find((x) => x.form === how.explain)?.rule;
    if (rule == null) {
      problems.push(`${entry.romaji}: conjugate.js has no "${how.explain}" rule (for ${slot})`);
      rule = "";
    }
  }
  return `<td><button type="button" class="form hidden-form"
    data-from-r="${esc(from.romaji)}" data-from-j="${esc(from.ja)}"
    data-to-r="${esc(to.romaji)}" data-to-j="${esc(to.ja)}"
    data-rule="${esc(rule)}" aria-label="Reveal form"><span class="rule">${esc(rule)}</span>${formText(to)}</button></td>`;
}

function formsGrid(cat, entry) {
  const forms = conjugate(cat.key, entry);
  if (!forms) return "";
  if (forms.error) return `<p class="warn">Can't conjugate: ${esc(forms.error)}</p>`;
  const derive = cat.derive(entry.type);
  const rows = cat.grid.map(([label, ...slots]) =>
    `<tr><th scope="row">${label}</th>${slots.map((s) => cell(entry, forms, derive, s)).join("")}</tr>`).join("");
  const special = forms.special ? `<p class="special">${entry.type === "irregular" ? "Irregular" : "Special"}: ${esc(forms.special)}</p>` : "";
  return `<div class="forms">
    <div class="forms-head"><span>Tap a form to see how it's built</span><button type="button" class="reveal-all">Reveal all</button></div>
    <div class="grid-wrap"><table class="grid"><thead><tr><th></th>${TENSES.map((t) => `<th>${t}</th>`).join("")}</tr></thead>
    <tbody>${rows}</tbody></table></div>${special}</div>`;
}

function word(cat, entry) {
  const search = [entry.romaji, entry.ja, entry.meaning, entry.notes].filter(Boolean).join(" ").toLowerCase();
  const grid = formsGrid(cat, entry);
  const notes = entry.notes ? `<div class="notes">${esc(entry.notes)}</div>` : "";
  const body = grid + notes;
  const head = `<span class="dict">${formText(entry)}</span><span class="meaning">${esc(entry.meaning)}</span>`;
  return body
    ? `<details class="word" data-search="${esc(search)}"><summary>${head}</summary><div class="body">${body}</div></details>`
    : `<div class="word plain-word" data-search="${esc(search)}"><div class="summary">${head}</div></div>`;
}

const sections = CATEGORIES.map((cat) => {
  const all = vocab[cat.key] ?? [];
  const groups = cat.groups.map(([type, label]) => {
    const entries = type ? all.filter((e) => e.type === type) : all;
    if (!entries.length) return "";
    return `<section class="group">${label ? `<h3>${esc(label)} <span class="count">${entries.length}</span></h3>` : ""}
      <div class="list">${entries.map((e) => word(cat, e)).join("")}</div></section>`;
  }).join("");
  return `<section id="${cat.key}" class="category"><h2>${cat.label} <span class="count">${all.length}</span></h2>${groups || `<p class="muted">No words yet.</p>`}</section>`;
}).join("");

// Every data category is shown, and every word lands in one of its groups.
for (const key of Object.keys(vocab)) {
  if (!CATEGORIES.some((c) => c.key === key)) problems.push(`category "${key}" isn't in the site's CATEGORIES`);
}
for (const cat of CATEGORIES) {
  const types = cat.groups.map(([type]) => type);
  if (types.includes(null)) continue;
  for (const e of vocab[cat.key] ?? []) {
    if (!types.includes(e.type)) problems.push(`${cat.key}: ${e.romaji} has type "${e.type}", which has no group`);
  }
}
if (problems.length) {
  console.error(`Not building: the page would be incomplete.\n  ${problems.join("\n  ")}`);
  process.exit(1);
}

const total = CATEGORIES.reduce((n, c) => n + (vocab[c.key]?.length ?? 0), 0);
const built = new Date().toISOString().slice(0, 10);

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Japanese Notes</title>
  <link rel="stylesheet" href="style.css">
  <noscript><style>.hidden-form { filter: none !important; cursor: default; } .reveal-all, .forms-head span { display: none; }</style></noscript>
</head>
<body>
  <header>
    <h1>日本語 <span>notes</span></h1>
    <nav>${CATEGORIES.map((c) => `<a href="#${c.key}">${c.label}</a>`).join("")}</nav>
    <input id="search" type="search" placeholder="Search…" hidden>
  </header>
  <main>
    ${sections}
    <p id="no-results" class="muted" hidden>No matches.</p>
  </main>
  <footer>${total} words · read-only · updated ${built}</footer>
  <script src="reveal.js"></script>
</body>
</html>
`;

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "index.html"), html);
for (const f of ["style.css", "reveal.js"]) copyFileSync(join(import.meta.dirname, f), join(OUT, f));

const bad = CATEGORIES.flatMap((c) => (vocab[c.key] ?? [])
  .map((e) => [e, conjugate(c.key, e)]).filter(([, f]) => f?.error).map(([e, f]) => `${e.romaji}: ${f.error}`));
console.log(`Built ${OUT}/index.html with ${total} words`);
if (bad.length) console.warn(`Words that can't be conjugated:\n  ${bad.join("\n  ")}`);
