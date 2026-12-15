// Read-only site behaviour: search, and revealing blurred forms.
//
// Revealing a form plays its rule: the form it's built from appears with the
// rule above it, the part that changes is struck out and collapses, the new
// ending types in, and then the finished form stays with the rule underneath.

const STEP = { rule: 650, drop: 450, perChar: 55, settle: 250 };
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

// Split two strings into shared start, removed end and added end (by code point).
function diff(from, to) {
  const a = [...from], b = [...to];
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return { keep: a.slice(0, i).join(""), drop: a.slice(i), add: b.slice(i) };
}

// One line (romaji or Japanese) of the animation.
function line(from, to, className, lang) {
  const { keep, drop, add } = diff(from, to);
  const row = el("span", `${className} anim-line`);
  if (lang) row.lang = lang;
  row.append(el("span", "keep", keep));
  const drops = drop.map((c) => row.appendChild(el("span", "ch drop", c === " " ? " " : c)));
  const adds = add.map((c) => row.appendChild(el("span", "ch add", c === " " ? " " : c)));
  return { row, drops, adds };
}

function finish(button) {
  const { toR, toJ, rule } = button.dataset;
  button.replaceChildren(el("span", "r", toR));
  if (toJ) button.append(el("span", "j", toJ));
  if (rule) button.append(el("span", "rule-caption", rule));
  button.classList.remove("hidden-form", "animating");
  button.classList.add("revealed");
}

async function reveal(button) {
  if (button.classList.contains("animating")) return;
  if (reduceMotion) return finish(button);
  const { fromR, fromJ, toR, toJ, rule } = button.dataset;
  button.classList.remove("hidden-form", "revealed");
  button.classList.add("animating");

  const lines = [line(fromR, toR, "r")];
  if (toJ) lines.push(line(fromJ, toJ, "j", "ja"));
  button.replaceChildren(el("span", "rule-banner", rule), ...lines.map((l) => l.row));

  await sleep(STEP.rule);
  for (const l of lines) l.drops.forEach((d) => d.classList.add("gone"));
  await sleep(lines.some((l) => l.drops.length) ? STEP.drop : 0);
  const longest = Math.max(...lines.map((l) => l.adds.length));
  for (let i = 0; i < longest; i++) {
    for (const l of lines) l.adds[i]?.classList.add("in");
    await sleep(STEP.perChar);
  }
  await sleep(STEP.settle);
  finish(button);
}

document.addEventListener("click", (e) => {
  const form = e.target.closest("button.form");
  if (form) return reveal(form);
  const all = e.target.closest(".reveal-all");
  if (all) all.closest(".forms").querySelectorAll("button.form:not(.revealed)").forEach(finish);
});

// Search: by word, Japanese, meaning and notes (not the hidden forms).
const search = document.getElementById("search");
search.hidden = false;
search.addEventListener("input", () => {
  const q = search.value.trim().toLowerCase();
  let any = false;
  for (const w of document.querySelectorAll(".word")) {
    w.hidden = Boolean(q) && !w.dataset.search.includes(q);
    any ||= !w.hidden;
  }
  for (const s of document.querySelectorAll(".group, .category")) {
    s.hidden = Boolean(q) && !s.querySelector(".word:not([hidden])");
  }
  document.getElementById("no-results").hidden = any || !q;
});
