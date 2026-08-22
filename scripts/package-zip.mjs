import { execSync } from "node:child_process";
import { mkdirSync, existsSync, rmSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const releaseDir = path.join(root, "release");
const distDir = path.join(root, "dist");
if (!existsSync(releaseDir)) mkdirSync(releaseDir);

const zipPath = path.join(releaseDir, "sound-enhancer.zip");
if (existsSync(zipPath)) rmSync(zipPath);

if (process.platform === "win32") {
  execSync(`powershell -NoProfile -Command "Compress-Archive -Path '${distDir}\\*' -DestinationPath '${zipPath}' -Force"`, { stdio: "inherit" });
} else {
  execSync(`cd "${distDir}" && zip -r -X "${zipPath}" . -x ".*"`, { stdio: "inherit" });
}

console.log(`Упаковано: ${zipPath}`);