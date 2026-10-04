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
// The sink is where the leak is stopped (review S1): drizzle's error message and enumerable fields carry the bound
// SQL params (typed words, store names, amounts). An Error becomes safeErr, a string is cut at "params:", and the
// `params` / `query` fields are never written, wherever they sit in the data.
function clean(d: unknown, depth = 0): unknown {
  if (d instanceof Error) return safeErr(d);
  if (typeof d === 'string') return d.split('\nparams:')[0];
  if (!d || typeof d !== 'object') return d;
  if (depth > 3) return '[…]'; // too deep to filter: a nested `params` must not slip through
  if (Array.isArray(d)) return d.map((x) => clean(x, depth + 1));
  return Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'params' && k !== 'query').map(([k, v]) => [k, clean(v, depth + 1)]));
}
function write(level: Level, msg: string, raw?: unknown) {
  const entry: LogEntry = { at: new Date().toISOString(), level, msg: msg.split('\nparams:')[0], data: clean(raw) };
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
  clear: (): void => { buffer.length = 0; },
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
