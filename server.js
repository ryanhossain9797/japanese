// Tiny local server: serves public/ and stores words in data/vocabulary.json.
// No dependencies. Run with: npm start
//
// The file is { <category>: [entry, ...] } and every entry has an "id".
// The page changes one word at a time:
//   GET    /api/vocabulary                  → the whole file
//   POST   /api/vocabulary/<category>        { entry }        → add, returns it with an id
//   PUT    /api/vocabulary/<category>/<id>   { base, entry }  → replace one word
//   DELETE /api/vocabulary/<category>/<id>   { base }         → delete one word
//   POST   /api/vocabulary/<category>/<id>/move { before | after: <id> }
//                                            → move a word next to another, returns the category
// `base` is the word as the page last saw it. If the stored word no longer
// matches (someone else changed it, or the file was edited by hand), the
// change is refused with 409 so nothing is silently overwritten.
import { createServer } from "node:http";
import { readFile, writeFile, rename } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join, extname, normalize } from "node:path";

const PORT = process.env.PORT || 3000;
const ROOT = import.meta.dirname;
const PUBLIC = join(ROOT, "public");
// VOCAB_FILE lets you point the server at another file (e.g. a test copy).
const VOCAB = process.env.VOCAB_FILE || join(ROOT, "data", "vocabulary.json");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

// ---- Storage ---------------------------------------------------------------

async function readVocab() {
  return JSON.parse(await readFile(VOCAB, "utf8"));
}

async function writeVocab(data) {
  // Write to a temp file then rename, so a crash never leaves half a file.
  const tmp = VOCAB + ".tmp";
  await writeFile(tmp, JSON.stringify(data, null, 2) + "\n");
  await rename(tmp, VOCAB);
}

// Run file changes one after another, so two saves can't interleave their
// read-modify-write and lose one of them.
let queue = Promise.resolve();
function exclusive(fn) {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}

// A short random id not used by any word yet.
function newId(data) {
  const taken = new Set(Object.values(data).flat().map((e) => e.id));
  let id;
  do id = randomUUID().slice(0, 8); while (taken.has(id));
  return id;
}

// Give an id to any word that doesn't have one (older data, hand edits).
// The id goes first so it's easy to spot in the file.
async function ensureIds() {
  await exclusive(async () => {
    const data = await readVocab();
    let changed = false;
    for (const entries of Object.values(data)) {
      entries.forEach((entry, i) => {
        if (entry.id) return;
        entries[i] = { id: newId(data), ...entry };
        changed = true;
      });
    }
    if (changed) await writeVocab(data);
  });
}

// ---- HTTP helpers ----------------------------------------------------------

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new HttpError(400, "invalid JSON");
  }
}

const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The page's copy of a word may not include the server-only id; strip ids
// from both sides so only the content is compared / stored.
function withoutId(entry) {
  const { id, ...rest } = entry;
  return rest;
}

// ---- API -------------------------------------------------------------------

async function api(req, parts) {
  const [category, id, action] = parts;
  if (!category) {
    if (req.method === "GET") return readVocab();
    throw new HttpError(405, "method not allowed");
  }
  if (!/^[a-z]+$/.test(category)) throw new HttpError(400, "bad category");
  if (req.method === "GET") throw new HttpError(405, "method not allowed");

  const body = await readJson(req);

  return exclusive(async () => {
    const data = await readVocab();
    const list = (data[category] ??= []);

    if (!id && req.method === "POST") {
      if (!isObject(body.entry)) throw new HttpError(400, "missing entry");
      const entry = { id: newId(data), ...withoutId(body.entry) };
      list.push(entry);
      await writeVocab(data);
      return entry;
    }

    if (!id) throw new HttpError(405, "method not allowed");
    const index = list.findIndex((e) => e.id === id);
    if (index === -1) throw new HttpError(404, "word not found");

    // A move only changes position, never content, so it needs no `base`:
    // it can't overwrite anyone's edits.
    if (action === "move" && req.method === "POST") {
      const where = "before" in body ? "before" : "after";
      const anchorId = body[where];
      if (anchorId === id) return list;
      const [moved] = list.splice(index, 1);
      const anchor = list.findIndex((e) => e.id === anchorId);
      if (anchor === -1) throw new HttpError(409, "the word it was dropped next to no longer exists");
      list.splice(where === "before" ? anchor : anchor + 1, 0, moved);
      await writeVocab(data);
      return list;
    }
    if (action) throw new HttpError(404, "unknown action");

    const current = list[index];
    if (!isObject(body.base) || !same(withoutId(current), withoutId(body.base))) {
      throw new HttpError(409, "word changed since you loaded it", { current });
    }

    if (req.method === "PUT") {
      if (!isObject(body.entry)) throw new HttpError(400, "missing entry");
      const entry = { id, ...withoutId(body.entry) };
      list[index] = entry;
      await writeVocab(data);
      return entry;
    }
    if (req.method === "DELETE") {
      list.splice(index, 1);
      await writeVocab(data);
      return { ok: true };
    }
    throw new HttpError(405, "method not allowed");
  });
}

// ---- Server ----------------------------------------------------------------

await ensureIds();

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");

    if (url.pathname === "/api/vocabulary" || url.pathname.startsWith("/api/vocabulary/")) {
      const parts = url.pathname.split("/").slice(3).filter(Boolean).map(decodeURIComponent);
      return send(res, 200, await api(req, parts));
    }

    // Static files
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    const file = normalize(join(PUBLIC, path));
    if (!file.startsWith(PUBLIC)) return send(res, 403, "Forbidden", "text/plain");
    const body = await readFile(file);
    send(res, 200, body, TYPES[extname(file)] || "application/octet-stream");
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message, ...err.extra });
    if (err.code === "ENOENT") return send(res, 404, "Not found", "text/plain");
    console.error(err);
    send(res, 500, { error: "server error" });
  }
}).listen(PORT, "127.0.0.1", () => {
  console.log(`Japanese notes running at http://localhost:${PORT}`);
});
