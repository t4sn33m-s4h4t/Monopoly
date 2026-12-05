// Decode the base64-encoded Richup assets in assets-b64/ into public/.
//
// Why this exists: the repo's snapshot push can only carry UTF-8 text, so
// binary files (MP3/PNG) cannot be pushed directly. The exact files live in
// assets-b64/ as base64 text (e.g. assets-b64/sounds/dice.mp3.b64) and this
// script decodes them into public/ (public/sounds/dice.mp3) before the build
// runs. package.json's "build" script runs this first, so a fresh Vercel
// deploy from the repo produces working /sounds/*.mp3 and /images/*.png.
//
// Idempotent: safe to run repeatedly — it just rewrites the same bytes.
// Run: node scripts/decode-assets.mjs

import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = path.join(repoRoot, "assets-b64");
const outDir = path.join(repoRoot, "public");

async function* walkB64(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walkB64(full);
    } else if (entry.isFile() && entry.name.endsWith(".b64")) {
      yield full;
    }
  }
}

let written = 0;
for await (const src of walkB64(srcDir)) {
  // assets-b64/sounds/dice.mp3.b64  ->  public/sounds/dice.mp3
  const rel = path.relative(srcDir, src).replace(/\.b64$/, "");
  const dest = path.join(outDir, rel);
  const b64 = (await readFile(src, "utf8")).replace(/\s+/g, "");
  const bytes = Buffer.from(b64, "base64");
  if (bytes.length === 0) {
    throw new Error(`decode-assets: ${rel} decoded to 0 bytes — bad base64?`);
  }
  // Integrity check: re-encoding must reproduce the input exactly.
  if (bytes.toString("base64") !== b64) {
    throw new Error(`decode-assets: ${rel} failed round-trip check — bad base64?`);
  }
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, bytes);
  written += 1;
}

console.log(`decode-assets: wrote ${written} file(s) to public/`);
