import { fileSharer, logFiles } from '@/platform/registry';
import { addSink, log, type LogEntry } from './log';
import { clearLogText, createFileSink, LOG_NAME, parseLogText, readLogText } from './logFile';

// The phone's log files live in documentDirectory/logs/ (phone spec §4.1, src/platform/providers/logFiles.ts).
// src/lib/logStore.web.ts is the web build's stand-in: the in-memory ring buffer only.
let installed = false;
export function installLogFile(): void {
  if (installed) return;
  installed = true;
  addSink(createFileSink(logFiles().fs));
}

// Everything the files hold (earlier sessions too), oldest first; the ring buffer if they cannot be read.
export async function readLogEntries(): Promise<LogEntry[]> {
  try {
    return parseLogText(readLogText(logFiles().fs));
  } catch {
    return log.entries();
  }
}

// Reset data: the files are removed and the ring buffer emptied. Never throws (a reset must finish).
export function clearLogFiles(): void {
  try { clearLogText(logFiles().fs); } catch { /* nothing to remove, or no file access */ }
  log.clear();
}

// Diagnose / Logboek → "Exporteer logboek": the current file through the share sheet. False when there is
// no file yet or the phone cannot share.
export async function exportLog(): Promise<boolean> {
  const uri = logFiles().uri(LOG_NAME);
  if (!uri || !(await fileSharer().isAvailable())) return false;
  await fileSharer().share(uri, { mime: 'text/plain', title: 'kompas.log' });
  return true;
}
