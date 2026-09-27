import { createFileSink, parseLogText, readLogText, type LogFileFs } from '../logFile';
import { addSink, log } from '../log';

// An in-memory logs/ directory.
function memFs(): LogFileFs & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    size: (n) => (files.get(n) ?? '').length,
    append: (n, text) => { files.set(n, (files.get(n) ?? '') + text); },
    move: (from, to) => { files.set(to, files.get(from) ?? ''); files.delete(from); },
    remove: (n) => { files.delete(n); },
    exists: (n) => files.has(n),
    read: (n) => files.get(n) ?? '',
  };
}
const now = (fn: () => void) => fn(); // flush synchronously

test('lines are appended to kompas.log, batched per flush', () => {
  const fs = memFs();
  const queued: (() => void)[] = [];
  const sink = createFileSink(fs, (fn) => queued.push(fn));
  sink('a'); sink('b');
  expect(fs.files.size).toBe(0);
  expect(queued).toHaveLength(1);
  queued[0]();
  expect(fs.read('kompas.log')).toBe('a\nb\n');
});

test('past 512 KB the file rolls to kompas.1.log; three files are kept', () => {
  const fs = memFs();
  const sink = createFileSink(fs, now);
  const big = 'x'.repeat(200 * 1024);
  for (let i = 0; i < 12; i++) sink(`${i}${big}`);
  expect([...fs.files.keys()].sort()).toEqual(['kompas.1.log', 'kompas.2.log', 'kompas.log']);
  expect(fs.size('kompas.log')).toBeLessThanOrEqual(512 * 1024);
  expect(fs.read('kompas.log')).toContain('11x');
});

test('a failing disk never throws out of the logger', () => {
  const fs = { ...memFs(), append: () => { throw new Error('ENOSPC'); } };
  const sink = createFileSink(fs, now);
  expect(() => sink('a')).not.toThrow();
});

test('the log text of the rolled file comes first, then the current one', () => {
  const fs = memFs();
  fs.append('kompas.1.log', 'old\n');
  fs.append('kompas.log', 'new\n');
  expect(readLogText(fs)).toBe('old\nnew\n');
});

test('parseLogText turns written lines back into entries, keeping multi-word data with the message', () => {
  const text = '2026-09-27T12:02:11.000Z INFO backup.export {"name":"k.enc"}\n2026-09-27T12:03:00.000Z ERROR ai.test failed\n\ngarbage line\n';
  expect(parseLogText(text)).toEqual([
    { at: '2026-09-27T12:02:11.000Z', level: 'info', msg: 'backup.export {"name":"k.enc"}' },
    { at: '2026-09-27T12:03:00.000Z', level: 'error', msg: 'ai.test failed' },
  ]);
});

test('addSink receives every line until removed', () => {
  const lines: string[] = [];
  const remove = addSink((l) => lines.push(l));
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  log.warn('sink.test', { n: 1 });
  remove();
  log.warn('sink.test after');
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatch(/^\S+ WARN sink\.test \{"n":1\}$/);
});
