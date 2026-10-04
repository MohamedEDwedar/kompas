type Level = 'info' | 'warn' | 'error';
// Structured, so Settings → Logboek can show its own "HH:MM:SS scope.event data" shape and filter by
// level and scope (closeout #57) without re-parsing the console line.
export interface LogEntry { at: string; level: Level; msg: string; data?: unknown }
const buffer: LogEntry[] = [];
const MAX = 2000;
// Extra destinations for every line (the rolling file on the phone, src/lib/logStore.ts).
type Sink = (line: string, entry: LogEntry) => void;
const sinks = new Set<Sink>();
export function addSink(fn: Sink): () => void {
  sinks.add(fn);
  return () => { sinks.delete(fn); };
}
const lineOf = (e: LogEntry) => `${e.at} ${e.level.toUpperCase()} ${e.msg}${e.data === undefined ? '' : ' ' + JSON.stringify(e.data)}`;
function write(level: Level, msg: string, data?: unknown) {
  const entry: LogEntry = { at: new Date().toISOString(), level, msg, data };
  buffer.push(entry); if (buffer.length > MAX) buffer.shift();
  const line = lineOf(entry);
  for (const sink of sinks) {
    try { sink(line, entry); } catch { /* a sink never breaks logging */ }
  }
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
// The in-memory ring buffer serves this session; on the phone every line also goes to the rolling file
// in documentDirectory/logs/ (src/lib/logFile.ts, phone spec §4.1).
// Safe to log: error name + message cut before "params:" (drizzle appends the bound SQL params, which hold
// typed words and list names); for a DrizzleQueryError the cause's message is the useful part.
export function safeErr(e: unknown): string {
  const err = e as { name?: string; message?: string; cause?: { message?: string } } | null;
  const name = err?.name ?? 'Error';
  const raw = err?.name === 'DrizzleQueryError' && err.cause?.message ? err.cause.message : (err?.message ?? String(e));
  return `${name}: ${raw.split('params:')[0].trim()}`;
}
