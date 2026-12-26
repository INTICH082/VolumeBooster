import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { deflateRawSync } from "node:zlib";

const targetArg = process.argv.find((arg) => arg.startsWith("--target="));
const target = targetArg ? targetArg.slice("--target=".length) : "chromium";

if (target !== "chromium" && target !== "firefox" && target !== "source") {
  throw new Error(`Unknown package target "${target}". Expected "chromium", "firefox", or "source".`);
}

const root = path.resolve(import.meta.dirname, "..");
const releaseDir = path.join(root, "release");
if (!existsSync(releaseDir)) mkdirSync(releaseDir, { recursive: true });

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { dosTime, dosDate };
}

function collectFiles(baseDir, filterFn, currentDir = baseDir, results = []) {
  const entries = readdirSync(currentDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const absPath = path.join(currentDir, entry.name);
    const relPath = path.relative(baseDir, absPath).split(path.sep).join("/");
    if (!filterFn(relPath, entry.isDirectory())) continue;
    if (entry.isDirectory()) {
      collectFiles(baseDir, filterFn, absPath, results);
    } else if (entry.isFile()) {
      results.push({ absPath, relPath });
    }
  }
  return results;
}

function writeZipArchive(files, zipPath) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { absPath, relPath } of files) {
    const rawData = readFileSync(absPath);
    const compressed = deflateRawSync(rawData, { level: 9 });
    const useDeflate = compressed.length < rawData.length;
    const payload = useDeflate ? compressed : rawData;
    const method = useDeflate ? 8 : 0;
    const checksum = crc32(rawData);
    const nameBuf = Buffer.from(relPath, "utf8");
    const { dosTime, dosDate } = dosDateTime(statSync(absPath).mtime);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(files.length, 8);
  endRecord.writeUInt16LE(files.length, 10);
  endRecord.writeUInt32LE(centralSize, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  if (existsSync(zipPath)) rmSync(zipPath);
  writeFileSync(zipPath, Buffer.concat([...localParts, ...centralParts, endRecord]));
}

if (target === "source") {
  const excludedTopLevel = new Set([
    ".git",
    "node_modules",
    "dist",
    "dist-firefox",
    "release",
    "test-results",
    "playwright-report",
  ]);
  const files = collectFiles(root, (relPath) => {
    const top = relPath.split("/")[0];
    if (excludedTopLevel.has(top)) return false;
    if (relPath.endsWith(".log") || relPath.endsWith(".DS_Store")) return false;
    return true;
  });
  const zipPath = path.join(releaseDir, "sound-enhancer-source.zip");
  writeZipArchive(files, zipPath);
  console.log(`Упаковано (${files.length} файлов): ${zipPath}`);
} else {
  const sourceDir = path.join(root, target === "firefox" ? "dist-firefox" : "dist");
  const zipName = target === "firefox" ? "sound-enhancer-firefox.zip" : "sound-enhancer.zip";
  const files = collectFiles(sourceDir, (relPath) => {
    if (relPath.endsWith(".map")) return false;
    if (path.basename(relPath).startsWith(".")) return false;
    return true;
  });
  const zipPath = path.join(releaseDir, zipName);
  writeZipArchive(files, zipPath);
  console.log(`Упаковано (${files.length} файлов): ${zipPath}`);
}
