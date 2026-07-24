export type DiagnosticLevel = "info" | "warn" | "error";

export interface DiagnosticEntry {
  ts: number;
  source: string;
  level: DiagnosticLevel;
  message: string;
}

const KEY = "diagnosticLog";
const MAX_ENTRIES = 60;

export async function logDiagnostic(source: string, level: DiagnosticLevel, message: string): Promise<void> {
  try {
    const result = await chrome.storage.local.get(KEY);
    const list = (result[KEY] as DiagnosticEntry[] | undefined) ?? [];
    list.push({ ts: Date.now(), source, level, message });
    while (list.length > MAX_ENTRIES) list.shift();
    await chrome.storage.local.set({ [KEY]: list });
  } catch {}
}

export async function getDiagnostics(): Promise<DiagnosticEntry[]> {
  const result = await chrome.storage.local.get(KEY);
  return (result[KEY] as DiagnosticEntry[] | undefined) ?? [];
}

export async function clearDiagnostics(): Promise<void> {
  await chrome.storage.local.remove(KEY);
}

export function formatDiagnosticsAsText(entries: DiagnosticEntry[]): string {
  return entries
    .map((e) => `[${new Date(e.ts).toISOString()}] ${e.level.toUpperCase()} (${e.source}) ${e.message}`)
    .join("\n");
}