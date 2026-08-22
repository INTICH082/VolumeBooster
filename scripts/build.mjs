import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");

const commonOptions = {
  bundle: true,
  format: "esm",
  target: "chrome116",
  sourcemap: "linked",
  logLevel: "info",
  outdir: "dist",
  outbase: "src",
  entryNames: "[dir]/[name]",
};

const iifeContext = await esbuild.context({
  ...commonOptions,
  format: "iife",
  entryPoints: ["src/content/content-script.ts"],
  minify: !watch,
});

const esmContext = await esbuild.context({
  ...commonOptions,
  format: "esm",
  entryPoints: [
    "src/background/service-worker.ts",
    "src/offscreen/offscreen.ts",
    "src/popup/popup.ts",
    "src/options/options.ts",
    "src/guide/guide.ts",
  ],
  minify: !watch,
});

if (watch) {
  await Promise.all([iifeContext.watch(), esmContext.watch()]);
  console.log("Наблюдение за изменениями...");
} else {
  await Promise.all([iifeContext.rebuild(), esmContext.rebuild()]);
  await Promise.all([iifeContext.dispose(), esmContext.dispose()]);
  console.log("Сборка завершена.");
}