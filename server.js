// Tiny local server: serves public/ and reads/writes data/vocabulary.json.
// No dependencies. Run with: npm start
import { createServer } from "node:http";
import { readFile, writeFile, rename } from "node:fs/promises";
import { join, extname, normalize } from "node:path";

const PORT = process.env.PORT || 3000;
const ROOT = import.meta.dirname;
const PUBLIC = join(ROOT, "public");
const VOCAB = join(ROOT, "data", "vocabulary.json");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

// { <category>: [entries...] }. Which categories exist is up to the page
// (CATEGORIES in public/app.js), so only the shape is checked here.
function isValidVocab(data) {
  return (
    data !== null &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    Object.values(data).every(Array.isArray)
  );
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");

    if (url.pathname === "/api/vocabulary") {
      if (req.method === "GET") {
        return send(res, 200, await readFile(VOCAB, "utf8"));
      }
      if (req.method === "PUT") {
        const data = JSON.parse(await readBody(req));
        if (!isValidVocab(data)) return send(res, 400, '{"error":"bad shape"}');
        // Write to a temp file then rename, so a crash never leaves half a file.
        const tmp = VOCAB + ".tmp";
        await writeFile(tmp, JSON.stringify(data, null, 2) + "\n");
        await rename(tmp, VOCAB);
        return send(res, 200, '{"ok":true}');
      }
      return send(res, 405, '{"error":"method not allowed"}');
    }

    // Static files
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    const file = normalize(join(PUBLIC, path));
    if (!file.startsWith(PUBLIC)) return send(res, 403, "Forbidden", "text/plain");
    const body = await readFile(file);
    send(res, 200, body, TYPES[extname(file)] || "application/octet-stream");
  } catch (err) {
    if (err.code === "ENOENT") return send(res, 404, "Not found", "text/plain");
    console.error(err);
    send(res, 500, '{"error":"server error"}');
  }
}).listen(PORT, "127.0.0.1", () => {
  console.log(`Japanese notes running at http://localhost:${PORT}`);
});
