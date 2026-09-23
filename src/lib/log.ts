type Level = 'info' | 'warn' | 'error';
const buffer: string[] = [];
const MAX = 2000;
function write(level: Level, msg: string, data?: unknown) {
  const line = `${new Date().toISOString()} ${level.toUpperCase()} ${msg}${data === undefined ? '' : ' ' + JSON.stringify(data)}`;
  buffer.push(line); if (buffer.length > MAX) buffer.shift();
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
  lines: () => [...buffer],
};
// ponytail: in-memory ring buffer; Phase 1 adds the rolling file in documentDirectory/logs/ (phone spec §4.1).
