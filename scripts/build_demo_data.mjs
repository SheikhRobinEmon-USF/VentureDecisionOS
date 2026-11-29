// Copy the pinned public seed into the web app's static assets with a digest manifest.
// Only labeled public fixtures are copied: no keys, local paths or private content.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const seedPath = join(root, "packages/fixtures/seed/ventures.json");
const raw = readFileSync(seedPath, "utf8");
const seed = JSON.parse(raw);
const forbidden = [/sk-or-[a-z0-9-]{10,}/i, /sk-[A-Za-z0-9]{20,}/, /\/home\/|\/Users\//, /OPENROUTER_API_KEY=\S+/];
for (const re of forbidden) if (re.test(raw)) throw new Error(`seed contains forbidden pattern ${re}`);
const out = join(root, "apps/web/public/demo-data");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "seed.json"), raw);
const manifest = { schema_version: seed.schema_version, generated_at: seed.generated_at, sha256: createHash("sha256").update(raw).digest("hex"), ventures: seed.ventures.map((v) => v.id) };
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 1));
// World geometry (Natural Earth via world-atlas, ISC) for the Economics Lab map; loaded only on that page.
mkdirSync(join(root, "apps/web/public/geo"), { recursive: true });
writeFileSync(join(root, "apps/web/public/geo/countries-110m.json"), readFileSync(join(root, "apps/web/node_modules/world-atlas/countries-110m.json")));
console.log(`demo-data: ${manifest.ventures.length} ventures, sha256 ${manifest.sha256.slice(0, 12)}`);
