import type { LogEntry } from './log';

// The rolling log file (phone spec §4.1): lines append to logs/kompas.log; past 512 KB it rolls to
// kompas.1.log, and three files are kept (kompas.log, .1, .2). The directory access sits behind LogFileFs
// so the rolling runs in node tests; src/lib/logStore.ts supplies the phone's documents directory.
export interface LogFileFs {
  size(name: string): number;
  append(name: string, text: string): void;
  move(from: string, to: string): void;
  remove(name: string): void;
  exists(name: string): boolean;
  read(name: string): string;
}

export const LOG_NAME = 'kompas.log';
const MAX_BYTES = 512 * 1024;
const KEEP = 3;
const rolled = (i: number) => `kompas.${i}.log`;

function roll(fs: LogFileFs) {
  if (fs.exists(rolled(KEEP - 1))) fs.remove(rolled(KEEP - 1));
  for (let i = KEEP - 2; i >= 1; i--) if (fs.exists(rolled(i))) fs.move(rolled(i), rolled(i + 1));
  fs.move(LOG_NAME, rolled(1));
}

// Lines are queued and written once per `schedule` tick, so a burst of log calls is one append.
export function createFileSink(fs: LogFileFs, schedule: (fn: () => void) => void = (fn) => setTimeout(fn, 0)): (line: string) => void {
  let pending: string[] = [];
  let queued = false;
  const flush = () => {
    queued = false;
    const text = pending.join('\n') + '\n';
    pending = [];
    try {
      const size = fs.exists(LOG_NAME) ? fs.size(LOG_NAME) : 0;
      if (size > 0 && size + text.length > MAX_BYTES) roll(fs);
      fs.append(LOG_NAME, text);
    } catch {
      // A full or unavailable disk must never take the app down through its logger; the ring buffer still has it.
    }
  };
  return (line) => {
    pending.push(line);
    if (!queued) {
      queued = true;
      schedule(flush);
    }
  };
}

// Reset: every log file goes (the log can name stores, banks and receipt lines).
export function clearLogText(fs: LogFileFs): void {
  for (const name of [LOG_NAME, ...Array.from({ length: KEEP - 1 }, (_, i) => rolled(i + 1))]) if (fs.exists(name)) fs.remove(name);
}

// Oldest first: the rolled files, then the current one.
export function readLogText(fs: LogFileFs): string {
  let text = '';
  for (let i = KEEP - 1; i >= 1; i--) if (fs.exists(rolled(i))) text += fs.read(rolled(i));
  return text + (fs.exists(LOG_NAME) ? fs.read(LOG_NAME) : '');
}

// Back from "<iso> <LEVEL> <msg + data>" (log.ts's line shape); the data stays part of the message text.
const LINE = /^(\d{4}-\d{2}-\d{2}T\S+) (INFO|WARN|ERROR) (.*)$/;
export function parseLogText(text: string): LogEntry[] {
  return text.split('\n').flatMap((l) => {
    const m = LINE.exec(l);
    return m ? [{ at: m[1], level: m[2].toLowerCase() as LogEntry['level'], msg: m[3] }] : [];
  });
}
