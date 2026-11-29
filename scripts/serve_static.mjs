// Minimal static server for the exported demo (tests and local preview). Mimics GitHub Pages:
// directory index.html, trailing-slash routes and an optional base path.
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { gzipSync } from "node:zlib";

const [dir = "out", port = "4173"] = process.argv.slice(2);
const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain", ".ico": "image/x-icon" };
createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (base && p.startsWith(base)) p = p.slice(base.length) || "/";
  let file = normalize(join(dir, p));
  if (!file.startsWith(normalize(dir))) { res.writeHead(403).end(); return; }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file) && existsSync(file + ".html")) file += ".html";
  if (!existsSync(file)) { res.writeHead(404, { "content-type": "text/html" }).end(existsSync(join(dir, "404.html")) ? readFileSync(join(dir, "404.html")) : "Not found"); return; }
  const type = types[extname(file)] ?? "application/octet-stream";
  const body = readFileSync(file);
  // GitHub Pages serves text assets gzip-compressed; mirror that so local audits are realistic.
  if (/gzip/.test(req.headers["accept-encoding"] ?? "") && /text|javascript|json|svg/.test(type)) {
    res.writeHead(200, { "content-type": type, "content-encoding": "gzip", "cache-control": "max-age=600" }).end(gzipSync(body));
  } else res.writeHead(200, { "content-type": type, "cache-control": "max-age=600" }).end(body);
}).listen(Number(port), "127.0.0.1", () => console.log(`serving ${dir} at http://127.0.0.1:${port}${base}/`));
