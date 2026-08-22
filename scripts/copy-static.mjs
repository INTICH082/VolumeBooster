import { cp, mkdir } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dist = path.join(root, "dist");

async function copy(fromRel, toRel = fromRel) {
  const from = path.join(root, fromRel);
  const to = path.join(dist, toRel);
  await mkdir(path.dirname(to), { recursive: true });
  await cp(from, to, { recursive: true });
}

await copy("manifest.json");
await copy("_locales", "_locales");
await copy("public/icons", "public/icons");
await copy("public/fonts", "public/fonts");
await copy("src/lib/fonts.css", "fonts.css");
await copy("src/popup/popup.html", "popup/popup.html");
await copy("src/popup/popup.css", "popup/popup.css");
await copy("src/options/options.html", "options/options.html");
await copy("src/options/options.css", "options/options.css");
await copy("src/guide/guide.html", "guide/guide.html");
await copy("src/guide/guide.css", "guide/guide.css");
await copy("src/offscreen/offscreen.html", "offscreen/offscreen.html");
await copy("src/worklet/noise-gate-processor.js", "worklet/noise-gate-processor.js");
await copy("src/worklet/loudness-meter-processor.js", "worklet/loudness-meter-processor.js");

console.log("Статические файлы скопированы в dist/.");