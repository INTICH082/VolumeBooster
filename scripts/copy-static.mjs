import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const targetArg = process.argv.find((arg) => arg.startsWith("--target="));
const target = targetArg ? targetArg.slice("--target=".length) : "chromium";

if (target !== "chromium" && target !== "firefox") {
  throw new Error(`Unknown static copy target "${target}". Expected "chromium" or "firefox".`);
}

const isFirefox = target === "firefox";
const root = path.resolve(import.meta.dirname, "..");
const outDir = path.join(root, isFirefox ? "dist-firefox" : "dist");

async function copy(fromRel, toRel = fromRel) {
  const from = path.join(root, fromRel);
  const to = path.join(outDir, toRel);
  await mkdir(path.dirname(to), { recursive: true });
  await cp(from, to, { recursive: true });
}

function buildFirefoxManifest(baseManifest) {
  const manifest = structuredClone(baseManifest);

  delete manifest.minimum_chrome_version;
  delete manifest.options_page;

  if (Array.isArray(manifest.permissions)) {
    manifest.permissions = manifest.permissions.filter(
      (permission) => permission !== "tabCapture" && permission !== "offscreen",
    );
  }

  manifest.background = {
    scripts: ["background/service-worker.js"],
    type: "module",
  };

  if (manifest.commands && typeof manifest.commands === "object") {
    delete manifest.commands["capture-tab-audio"];
  }

  manifest.browser_specific_settings = {
    gecko: {
      id: "sound-enhancer@intich082.github.io",
      strict_min_version: "140.0",
      data_collection_permissions: {
        required: ["none"],
      },
    },
  };

  return manifest;
}

if (isFirefox) {
  const raw = await readFile(path.join(root, "manifest.json"), "utf8");
  const firefoxManifest = buildFirefoxManifest(JSON.parse(raw));
  await mkdir(outDir, { recursive: true });
  await writeFile(
    path.join(outDir, "manifest.json"),
    `${JSON.stringify(firefoxManifest, null, 2)}\n`,
    "utf8",
  );
} else {
  await copy("manifest.json");
}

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
if (!isFirefox) {
  await copy("src/offscreen/offscreen.html", "offscreen/offscreen.html");
}
await copy("src/worklet/noise-gate-processor.js", "worklet/noise-gate-processor.js");
await copy("src/worklet/loudness-meter-processor.js", "worklet/loudness-meter-processor.js");

console.log(`Статические файлы (${target}) скопированы в ${isFirefox ? "dist-firefox" : "dist"}/.`);
