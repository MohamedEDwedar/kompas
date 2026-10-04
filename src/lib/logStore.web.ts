import { log, type LogEntry } from './log';

// Web keeps no log file (the web build runs the demo); the ring buffer is the whole log.
export function installLogFile(): void {}
export async function readLogEntries(): Promise<LogEntry[]> {
  return log.entries();
}
export function clearLogFiles(): void {
  log.clear();
}
export async function exportLog(): Promise<boolean> {
  return false;
}
