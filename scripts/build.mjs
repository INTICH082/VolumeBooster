import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");
const targetArg = process.argv.find((arg) => arg.startsWith("--target="));
const target = targetArg ? targetArg.slice("--target=".length) : "chromium";

if (target !== "chromium" && target !== "firefox") {
  throw new Error(`Unknown build target "${target}". Expected "chromium" or "firefox".`);
}

const isFirefox = target === "firefox";
const outdir = isFirefox ? "dist-firefox" : "dist";
const esbuildTarget = isFirefox ? "firefox140" : "chrome116";

const commonOptions = {
  bundle: true,
  format: "esm",
  target: esbuildTarget,
  sourcemap: watch ? "linked" : false,
  logLevel: "info",
  outdir,
  outbase: "src",
  entryNames: "[dir]/[name]",
};

const iifeContext = await esbuild.context({
  ...commonOptions,
  format: "iife",
  entryPoints: ["src/content/content-script.ts"],
  minify: !watch,
});

const esmEntryPoints = [
  "src/background/service-worker.ts",
  "src/popup/popup.ts",
  "src/options/options.ts",
  "src/guide/guide.ts",
];
if (!isFirefox) {
  esmEntryPoints.push("src/offscreen/offscreen.ts");
}

const esmContext = await esbuild.context({
  ...commonOptions,
  format: "esm",
  entryPoints: esmEntryPoints,
  minify: !watch,
});

if (watch) {
  await Promise.all([iifeContext.watch(), esmContext.watch()]);
  console.log(`Наблюдение за изменениями (${target})...`);
} else {
  await Promise.all([iifeContext.rebuild(), esmContext.rebuild()]);
  await Promise.all([iifeContext.dispose(), esmContext.dispose()]);
  console.log(`Сборка (${target}) завершена в ${outdir}/.`);
}
