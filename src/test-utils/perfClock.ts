// Shared by the perf suites (*perf.test.ts[x], run serially by tools/run-tests.mjs): how to hold a millisecond budget to the
// work and not to how busy the machine is. Other jest runs, other lanes and a browser share the cores, and a core under
// that load runs the same work 2-3x slower, so a fixed wall-clock budget measured the load.
//   - `best`: the fastest of several runs. The work is deterministic synchronous JS and SQLite, so a run can only be slowed
//     (a GC pause, another process on the core), never sped up: the minimum is the run the machine disturbed least.
//     A run past LONG_MS also counts its CPU time when that is smaller: a long run is time-sliced when cores are shared
//     (a 140 ms job read 500 ms), and the CPU clock does not count the slices it waited. A short run stays on the wall
//     clock because process.cpuUsage ticks every ~15.6 ms on Windows: a 6 ms query would read 0 or 15.6.
//   - `loadFactor`: what the machine costs now against when the budgets were set. A fixed reference read (a GROUP BY over
//     20 000 rows, ~1.5 ms idle) is timed, fastest of nine, and its ratio to REF_IDLE_MS (never below 1) widens a
//     budget. The reference slows with the machine, a regression in the code under test does not, so it still shows.
import Database from 'better-sqlite3';

/** process.hrtime: the jest-expo environment's performance.now() has millisecond steps. */
export const hrMs = () => Number(process.hrtime.bigint()) / 1e6;
export const cpuMs = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };

const LONG_MS = 60;
/** The reference read's time on an idle development machine (its fastest run seen beside other work: 1.9 ms). */
const REF_IDLE_MS = 1.5;
let ref: Database.Database | undefined;
export function loadFactor(): number {
  if (!ref) {
    ref = new Database(':memory:');
    ref.exec('create table r (k integer not null, v integer not null)');
    const ins = ref.prepare('insert into r values (?, ?)');
    ref.transaction(() => { for (let i = 0; i < 20_000; i++) ins.run(i % 97, i); })();
  }
  const q = ref.prepare('select k, count(*) c, sum(v) s from r group by k');
  let best = Infinity;
  for (let i = 0; i < 9; i++) { const t0 = hrMs(); q.all(); best = Math.min(best, hrMs() - t0); }
  return Math.max(1, best / REF_IDLE_MS);
}

/** The cost a budget is checked against, from the wall and CPU times of the same runs. */
export function bestOf(wall: number[], cpu: number[]): number {
  const w = Math.min(...wall);
  return w >= LONG_MS ? Math.min(w, ...cpu) : w;
}

/** Times a sync or async function: a warm-up, then `n` runs; `{ cost, load }` for `expect(cost).toBeLessThan(budget * load)`. */
export async function timeBest(fn: () => unknown, n = 7): Promise<{ cost: number; load: number }> {
  await fn();
  const before = loadFactor();
  const wall: number[] = [];
  const cpu: number[] = [];
  for (let i = 0; i < n; i++) {
    const w0 = hrMs();
    const c0 = cpuMs();
    await fn();
    cpu.push(cpuMs() - c0);
    wall.push(hrMs() - w0);
  }
  return { cost: bestOf(wall, cpu), load: Math.max(before, loadFactor()) };
}
