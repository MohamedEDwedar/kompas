type Level = 'info' | 'warn' | 'error';
// Structured, so Settings → Logboek can show its own "HH:MM:SS scope.event data" shape and filter by
// level and scope (closeout #57) without re-parsing the console line.
export interface LogEntry { at: string; level: Level; msg: string; data?: unknown }
const buffer: LogEntry[] = [];
const MAX = 2000;
const lineOf = (e: LogEntry) => `${e.at} ${e.level.toUpperCase()} ${e.msg}${e.data === undefined ? '' : ' ' + JSON.stringify(e.data)}`;
function write(level: Level, msg: string, data?: unknown) {
  const entry: LogEntry = { at: new Date().toISOString(), level, msg, data };
  buffer.push(entry); if (buffer.length > MAX) buffer.shift();
  const line = lineOf(entry);
  // `info` used to go to the ring buffer only, which meant the most useful breadcrumbs were invisible
  // while debugging on a device — print them in development too.
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else if (__DEV__) console.log(line);
}
export const log = {
  info: (m: string, d?: unknown) => write('info', m, d),
  warn: (m: string, d?: unknown) => write('warn', m, d),
  error: (m: string, d?: unknown) => write('error', m, d),
  lines: () => buffer.map(lineOf),
  entries: (): LogEntry[] => [...buffer],
};
// ponytail: in-memory ring buffer; Phase 1 adds the rolling file in documentDirectory/logs/ (phone spec §4.1).
