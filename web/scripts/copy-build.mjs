// Copy the Vite build into the Python package so `chiaro serve` ships the web app.
import { cpSync, existsSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, "..", "dist");
const target = join(here, "..", "..", "src", "chiaro", "api", "static");

if (!existsSync(join(dist, "index.html"))) {
  console.error("copy-build: dist/index.html missing; run vite build first");
  process.exit(1);
}
for (const entry of readdirSync(target)) {
  if (entry !== ".gitkeep") rmSync(join(target, entry), { recursive: true, force: true });
}
cpSync(dist, target, { recursive: true });
console.log(`copy-build: ${dist} → ${target}`);
