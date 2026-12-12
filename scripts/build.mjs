// Копия для автономного запуска генерируется из канонического источника.
// Источник правды: world-clock-lively/index.html
// Генерируется:   world-clock-wallpaper.html (не редактировать вручную!)
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "world-clock-lively", "index.html");
const dst = join(root, "world-clock-wallpaper.html");
const checkOnly = process.argv.includes("--check");

const data = readFileSync(src);
const hash = createHash("sha256").update(data).digest("hex").slice(0, 16);

if (checkOnly) {
  let current = null;
  try { current = readFileSync(dst); } catch { /* файла ещё нет */ }
  if (!current || !current.equals(data)) {
    console.error(`OUT OF SYNC: ${dst} не совпадает с ${src}. Запустите: npm run build`);
    process.exit(1);
  }
  console.log(`OK: world-clock-wallpaper.html синхронизирован (${data.length} байт, sha256:${hash}…)`);
} else {
  writeFileSync(dst, data);
  console.log(`built: world-clock-wallpaper.html (${data.length} байт, sha256:${hash}…) ← world-clock-lively/index.html`);
}
