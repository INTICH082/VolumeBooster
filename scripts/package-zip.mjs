import { execSync } from "node:child_process";
import { mkdirSync, existsSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const releaseDir = path.join(root, "release");
if (!existsSync(releaseDir)) mkdirSync(releaseDir);

const zipPath = path.join(releaseDir, "volume-booster.zip");
execSync(`cd dist && zip -r -X "${zipPath}" . -x ".*"`, { stdio: "inherit" });
console.log(`Упаковано: ${zipPath}`);