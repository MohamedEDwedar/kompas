import { makeTestDb } from '@/data/__tests__/testDb';
import { editTask } from '@/data/repos/tasks';
import { answerTaskCheck } from '@/hooks/useTasks';
import type { ExtractedTask } from '../extractTask';
import { saveTask } from '../sync';

/*
 * C10 Task 9, fix round 4: every short sequence of one sender's appointment mails, read by the real mail step on a test
 * database, against four invariants stated from what the mails say (not from what the code does).
 *
 * In the suite: up to 2 mails with an edit and an answer between them, in two of the four settings. The larger run (3 mails,
 * all settings, some minutes) prints every kind of violation, the accepted ones counted by name:
 *   KOMPAS_SEQUENCES=3 npx jest --ci --runInBand src/integrations/mail/__tests__/sequences.test.ts
 * A step (one mail read, one edit, one answer) depends on the task rows and the mail only, so each distinct step runs once on
 * the database and its result is reused.
 */
const LARGE = !!process.env.KOMPAS_SEQUENCES;
const MAX = Number(process.env.KOMPAS_SEQUENCES ?? 2);
const NOW = new Date('2026-09-20T10:00:00Z'); // every start below is ahead
const SENDER = 'care@dentist.nl';
// Of the arrival times only the order against the mail being read matters: the mails read before it are all older, or all newer.
const ARRIVED = '2026-09-19T08:00:00Z';
const OLDER = '2026-09-19T07:00:00Z';
const NEWER = '2026-09-19T09:00:00Z';

// ── The mails ──
// A and B are two appointments; one of them is moved to C or D.
type Name = 'A' | 'B' | 'C' | 'D';
type Starts = Record<Name, string>;
const SCENARIOS: Record<string, Starts> = {
  'one day': { A: '2026-09-23T10:00', B: '2026-09-23T15:00', C: '2026-09-30T10:00', D: '2026-09-23T11:00' },
  'two days': { A: '2026-09-23T10:00', B: '2026-09-30T14:30', C: '2026-09-30T10:00', D: '2026-09-23T11:00' },
};
const dayOf = (s: string) => s.slice(0, 10);

/** `from`: the start the mail names, 'day' for only the day of A, null when it names none. `sure`: read with confidence. */
interface Mail { kind: 'confirm' | 'remind' | 'move' | 'cancel'; from: Name | 'day' | null; to?: Name; sure: boolean }
const mailName = (m: Mail) => `${m.kind} ${m.from ?? '?'}${m.to ? `>${m.to}` : ''}${m.sure ? '' : ' (doubtful)'}`;
const change = (kind: 'move' | 'cancel', from: Mail['from'], to?: Name): Mail[] => [true, false].map((sure) => ({ kind, from, to, sure }));
const ALPHABET: Mail[] = [
  { kind: 'confirm', from: 'A', sure: true }, { kind: 'confirm', from: 'B', sure: true },
  { kind: 'remind', from: 'A', sure: true }, { kind: 'remind', from: 'C', sure: true },
  ...change('move', 'A', 'C'), ...change('move', 'A', 'D'), ...change('move', 'C', 'D'),
  ...change('move', 'day', 'C'), ...change('move', 'day', 'D'), ...change('move', null, 'C'), ...change('move', null, 'D'),
  ...change('cancel', 'A'), ...change('cancel', 'B'), ...change('cancel', 'C'), ...change('cancel', null),
];

/** Whether `m` makes sense after `past` (both in arrival order): no mail about an appointment that is no longer there, except a repeat. */
function follows(past: Mail[], m: Mail, starts: Starts): boolean {
  const is = (x: Mail) => x.kind === m.kind && x.from === m.from && x.to === m.to;
  const repeat = past.some(is);
  const last = past[past.length - 1];
  if (last && is(last) && last.sure === m.sure) return false; // the second invariant reads the last mail again
  const { standing, gone } = truth(past, starts);
  if (m.to && gone.has(m.to)) return false;
  if (repeat && m.kind !== 'confirm') return !m.to || standing.has(m.to);
  switch (m.kind) {
    case 'confirm': return gone.get(m.from as Name) === 'cancelled' || !past.some((x) => x.from === m.from && x.kind !== 'cancel') || past.some((x) => x.kind === 'cancel' && !x.from);
    case 'remind': return m.from === 'A' ? !gone.has('A') : standing.has('C');
    case 'move':
      if (m.from === 'day') return (['A', 'B', 'D'] as Name[]).some((n) => n !== m.to && standing.has(n) && dayOf(starts[n]) === dayOf(starts.A)) || !gone.has('A');
      return !m.from || (m.from === 'A' ? !gone.has('A') : standing.has('C'));
    case 'cancel': return !m.from || (m.from === 'C' ? standing.has('C') : !gone.has(m.from as Name));
  }
}

interface Known { moved: boolean; guess: boolean }
/**
 * What the mails say, in arrival order: the starts that stand (`moved`: a mail moved an appointment there, so it may carry
 * the "changed" chip; `guess`: that mail did not say which one), and those a mail about them moved or cancelled. A mail
 * that does not say which appointment it means takes none away; only the day names one when one is known on that day.
 */
function truth(mails: Mail[], starts: Starts): { standing: Map<Name, Known>; gone: Map<Name, 'moved' | 'cancelled'> } {
  const standing = new Map<Name, Known>();
  const gone = new Map<Name, 'moved' | 'cancelled'>();
  const drop = (n: Name, why: 'moved' | 'cancelled') => { standing.delete(n); gone.set(n, why); };
  for (const m of mails) {
    let from = m.from;
    if (from === 'day') {
      const there = [...standing.keys()].filter((n) => dayOf(starts[n]) === dayOf(starts.A) && n !== m.to);
      from = there.length === 1 ? there[0] : null;
    }
    if (m.kind === 'confirm' || m.kind === 'remind') {
      standing.set(from!, { moved: standing.get(from!)?.moved ?? false, guess: false });
      gone.delete(from!);
    } else {
      if (from) drop(from, m.kind === 'move' ? 'moved' : 'cancelled');
      if (m.to) { standing.set(m.to, { moved: true, guess: !m.from && (standing.get(m.to)?.guess ?? true) }); gone.delete(m.to); }
    }
  }
  return { standing, gone };
}

// ── The app: one step on the real functions, remembered by the rows it started from ──
const COLUMNS = ['id', 'title', 'summary', 'starts_at', 'ends_at', 'due_at', 'place', 'needs_check', 'change', 'status', 'feedback', 'owner_edited', 'mail_day', 'booking_ref', 'mail_at', 'moved_from'] as const;
type Row = { [K in 'id' | 'needs_check' | 'owner_edited']: number } & { [K in Exclude<(typeof COLUMNS)[number], 'id' | 'needs_check' | 'owner_edited'>]: string | null };
interface State { key: number; rows: Row[] }
type Task = Parameters<typeof saveTask>[5];

function app() {
  const { db, raw } = makeTestDb();
  raw.exec("insert into mail_accounts (id, provider, address, display, status, secret_ref, created_at) values (1, 'gmail_api', 'a@b.nl', 'a', 'connected', 's', 't')");
  raw.exec("insert into mail_messages (id, mail_account_id, message_id, sender, subject, received_at) values (1, 1, 'm', 's', 's', 't')");
  const load = raw.prepare(`insert into tasks (source, kind, sender, urgency, confidence, created_at, ${COLUMNS.join(', ')}) values ('mail', 'appointment', '${SENDER}', 0, 0.9, 't', ${COLUMNS.map((c) => `@${c}`).join(', ')})`);
  const all = raw.prepare(`select ${COLUMNS.join(', ')} from tasks order by id`);
  const [begin, rollback] = [raw.prepare('begin'), raw.prepare('rollback')];
  const states = new Map<string, State>();
  const done = new Map<string, State>();
  const state = (rows: Row[]): State => {
    const text = JSON.stringify(rows);
    if (!states.has(text)) states.set(text, { key: states.size, rows });
    return states.get(text)!;
  };
  const step = async (s: State, name: string, run: () => Promise<unknown>): Promise<State> => {
    const key = `${s.key} ${name}`;
    const known = done.get(key);
    if (known) return known;
    begin.run(); // rolled back after every step: the database stays empty
    for (const r of s.rows) load.run(r);
    await run();
    const next = state(all.all() as Row[]);
    rollback.run();
    done.set(key, next);
    return next;
  };
  return {
    empty: state([]),
    steps: () => done.size,
    /** The state as the next mail finds it, everything read so far having arrived before (or after) it. */
    arrived: (s: State, at: string) => state(s.rows.map((r) => ({ ...r, mail_at: at }))),
    read: (s: State, m: Mail, starts: Starts, ref: string | null) => step(s, `${mailName(m)} ${m.from === 'B' ? starts.B : ''} ${ref}`, () => {
      const isChange = m.kind === 'move' || m.kind === 'cancel';
      const start = m.kind === 'move' ? starts[m.to!] : m.from ? starts[m.from as Name] : null;
      const x: ExtractedTask = {
        title: isChange ? 'About your visit' : 'Visit', summary: m.sure ? 'Your visit' : 'In other words', startsAt: start, endsAt: null, dueAt: null, place: 'Church Street 1', action: null, reference: ref,
        previousStartsAt: m.kind !== 'move' || !m.from ? null : m.from === 'day' ? dayOf(starts.A) : starts[m.from], cancelled: m.kind === 'cancel',
      };
      const task: Task = m.kind === 'confirm' ? 'new' : m.kind === 'remind' ? 'reminder' : 'changed_or_cancelled';
      return saveTask(db, 1, 'mail', { id: 'm', from: SENDER, subject: 's', receivedAt: ARRIVED }, { kind: 'appointment', needsCheck: !m.sure, urgency: 0, change: isChange, confidence: m.sure ? 0.9 : 0.6 }, task, x, null, NOW);
    }),
    /** The owner changes the place: the sheet saves every field. */
    edit: (s: State, id: number) => step(s, `edit ${id}`, () => {
      const r = s.rows[id - 1];
      return editTask(db, id, { title: r.title!, startsAt: r.starts_at, endsAt: r.ends_at, dueAt: r.due_at, place: 'At home' }, NOW);
    }),
    answer: (s: State, id: number, right: boolean) => step(s, `answer ${id} ${right}`, () => answerTaskCheck(db, id, right, NOW)),
  };
}

// ── The invariants ──
const startOf = (r: Row) => r.starts_at ?? r.due_at;
const asks = (r: Row) => r.status === 'open' && r.needs_check > 0;
/** Whether the owner can see the appointment at `start`: on its own item, or on one that asks and holds or came from that start. */
function shown(rows: Row[], start: string, k: Known): boolean {
  return rows.some((r) => {
    if (r.status !== 'open') return false;
    if (startOf(r) === start && (!r.change || (k.moved && r.change === 'changed'))) return true;
    if (asks(r) && (startOf(r) === start || r.moved_from === start)) return true;
    // An item the owner edited keeps the owner's start: the chip (for a guess: the question) tells of the new one.
    return k.moved && !!r.owner_edited && (asks(r) || (!k.guess && !!r.change && r.mail_day === dayOf(start)));
  });
}

interface Violation { inv: 1 | 2 | 3 | 4; what: string; setting: string; ops: string[]; rows: Row[]; start?: string }

/** Known and accepted, each with its shortest example. A violation that fits none of them fails the test. */
const EXCEPTIONS: { name: string; example: string; fits: (v: Violation) => boolean }[] = [
  {
    name: 'an item the owner edited absorbs another time of its day (the time may be the owner\'s)',
    example: 'confirm A; edit A; confirm B, both on one day: B is not shown',
    fits: (v) => !!v.start && v.rows.some((r) => !!r.owner_edited && (dayOf(startOf(r) ?? '') === dayOf(v.start!)
      // the day a mail read with confidence moved it to
      || (r.mail_day === dayOf(v.start!) && v.ops.some((o) => /^move \S+>\w$/.test(o))))),
  },
  {
    name: 'only the old day is known: of two appointments that day the wrong one may be superseded, read newest first',
    example: 'move day>C; confirm B; confirm A, newest first: B is not shown',
    fits: (v) => !!v.start && v.setting.endsWith('newest first') && v.ops.some((o) => o.startsWith('move day>')) && dayOf(v.start) === dayOf(SCENARIOS['one day'].A),
  },
  {
    name: 'No to a second change also clears the "changed" chip of the first (the appointment is at the right time)',
    example: 'move A>C; move C>D (doubtful); No: C without the chip',
    fits: (v) => v.what === 'the earlier chip "changed" is lost',
  },
];

interface Run { state: State; read: number[]; ops: string[]; mails: Mail[]; void: Set<number>; asked: Map<number, { by: number; before: Row | null }>; known: Set<number> }

async function check(a: ReturnType<typeof app>): Promise<{ cases: number; violations: Violation[] }> {
  let cases = 0;
  const violations: Violation[] = [];
  const all: Mail[][] = [];
  for (const [scenario, starts] of Object.entries(SCENARIOS)) {
    all.length = 0;
    const grow = (past: Mail[]) => { for (const m of ALPHABET) if (follows(past, m, starts)) { const s = [...past, m]; all.push(s); if (s.length < MAX) grow(s); } };
    grow([]);
    for (const ref of LARGE ? ['BK-77', null] : [scenario === 'one day' ? 'BK-77' : null]) for (const newestFirst of [false, true]) for (const mails of all) {
      const setting = `${scenario}, ${ref ? 'number' : 'no number'}, ${newestFirst ? 'newest first' : 'oldest first'}`;
      const n = mails.length;
      const order = mails.map((_, i) => (newestFirst ? n - 1 - i : i));
      const readMail = async (r: Run, i: number): Promise<Run> => {
        const state = await a.read(a.arrived(r.state, newestFirst ? NEWER : OLDER), mails[i], starts, ref);
        const asked = new Map(r.asked);
        state.rows.forEach((row, x) => {
          const before = r.state.rows[x] ?? null;
          if (!row.needs_check) asked.delete(row.id);
          else if (!before || !before.needs_check || (before.needs_check !== row.needs_check && !['confirm', 'remind'].includes(mails[i].kind))) asked.set(row.id, { by: i, before });
        });
        return { ...r, state, asked, read: [...r.read, i], ops: [...r.ops, mailName(mails[i])] };
      };
      const answer = async (r: Run, id: number, right: boolean): Promise<Run> => {
        const q = r.asked.get(id)!;
        const asked = new Map(r.asked);
        asked.delete(id);
        const next: Run = { ...r, state: await a.answer(r.state, id, right), asked, ops: [...r.ops, right ? 'Yes' : 'No'], void: new Set(r.void), mails: [...r.mails] };
        const m = mails[q.by];
        const item = r.state.rows[id - 1];
        // The owner says the mail is not right, and with it every doubtful mail read so far that says the same.
        if (!right) r.read.forEach((i) => { const o = mails[i]; if (i === q.by || (!o.sure && o.kind === m.kind && (m.to ? o.to === m.to : o.from === m.from))) next.void.add(i); });
        else if (q.before) { // now it is said which one the mail meant
          const from = (Object.keys(starts) as Name[]).find((k) => starts[k] === startOf(q.before!)) ?? null;
          if (item.owner_edited && m.to) next.mails[q.by] = { kind: 'move', from: null, to: from ?? m.to, sure: true }; // the item stays where the owner has it, with the chip
          else if (!m.from) next.mails[q.by] = { ...m, from };
        }
        return next;
      };
      const say = (r: Run, only: (i: number) => boolean) => truth(r.mails.filter((_, i) => only(i) && !r.void.has(i)), starts);
      const finish = async (r: Run) => {
        cases++;
        const add = (inv: Violation['inv'], what: string, rows: Row[], extra: string[] = [], start?: string) => violations.push({ inv, what, setting, ops: [...r.ops, ...extra], rows, start });
        const owned = (rows: Row[], extra: string[]) => { for (const row of rows) if (row.owner_edited && r.known.has(row.id) && (row.place !== 'At home' || row.title !== r.state.rows[row.id - 1].title || startOf(row) !== startOf(r.state.rows[row.id - 1]))) add(4, 'an edited field was replaced', rows, extra); };
        const { rows } = r.state;
        // 1. Every appointment that stands is shown.
        for (const [name, k] of say(r, () => true).standing) if (!shown(rows, starts[name], k)) add(1, `${name} is not shown`, rows, [], starts[name]);
        // 2. The last mail once more.
        const last = r.read[r.read.length - 1];
        const again = async (s: State, extra: string[], yesTo?: Row) => {
          const next = await a.read(s, mails[last], starts, ref);
          if (next.rows.length > s.rows.length) add(2, 'the last mail again adds an item', next.rows, [...extra, 'again']);
          else if (s.rows.some((x, i) => (['title', 'place', 'starts_at', 'due_at', 'change', 'status'] as const).some((c) => x[c] !== next.rows[i][c]))) add(2, 'the last mail again changes an item', next.rows, [...extra, 'again']);
          // Accepted (finding A): an item the owner edited cannot show the other day, so its mail asks again.
          else if (s.rows.some((x, i) => next.rows[i].needs_check !== x.needs_check && !(yesTo?.owner_edited && yesTo.id === x.id))) add(2, 'the last mail again changes a question', next.rows, [...extra, 'again']);
          owned(next.rows, [...extra, 'again']);
        };
        await again(r.state, []);
        owned(rows, []);
        for (const row of rows.filter(asks)) {
          const yes = await answer(r, row.id, true);
          await again(yes.state, ['Yes'], row);
          // 3. No gives back what was known before the mail that asked, arrived or read.
          const q = r.asked.get(row.id)!;
          const no = await answer(r, row.id, false);
          const before = say(r, (i) => i !== q.by && (i < q.by || r.read.indexOf(i) < r.read.indexOf(q.by)));
          const now = say(no, () => true);
          for (const [name, k] of before.standing) if (now.standing.has(name) && !shown(no.state.rows, starts[name], k)) add(3, `${name} is lost`, no.state.rows, ['No'], starts[name]);
          // The same for what a confirmation or reminder says, whenever it came, and for a later move the question was not about.
          for (const [name, k] of now.standing) if (!before.standing.has(name) && r.mails.some((m, i) => !no.void.has(i) && (['confirm', 'remind'].includes(m.kind) ? m.from === name : !q.before && m.sure && !!m.from && m.to === name)) && !shown(no.state.rows, starts[name], k)) add(3, `${name}, confirmed later, is lost`, no.state.rows, ['No'], starts[name]);
          const after = no.state.rows[row.id - 1];
          if (q.before?.change && after.change !== q.before.change) add(3, `the earlier chip "${q.before.change}" is lost`, no.state.rows, ['No']);
          owned(no.state.rows, ['No']);
        }
      };
      const go = async (r: Run, k: number, edited: boolean, answered: boolean): Promise<void> => {
        const next = await readMail(r, order[k]);
        if (k === n - 1) return finish(next);
        await go(next, k + 1, edited, answered);
        const edits = async (from: Run, thenAnswer: boolean) => {
          if (edited) return;
          for (const row of from.state.rows) if (row.status === 'open') {
            const e: Run = { ...from, state: await a.edit(from.state, row.id), known: new Set([...from.known, row.id]), ops: [...from.ops, `edit ${(Object.keys(starts) as Name[]).find((x) => starts[x] === startOf(row)) ?? '-'}`] };
            await go(e, k + 1, true, answered || !thenAnswer);
            if (thenAnswer) await answers(e, true);
          }
        };
        const answers = async (from: Run, isEdited: boolean) => {
          if (answered) return;
          for (const [id, q] of from.asked) if (q.by === order[k] && asks(from.state.rows[id - 1])) for (const right of [true, false]) {
            const x = await answer(from, id, right);
            await go(x, k + 1, isEdited, true);
            if (!isEdited) await edits(x, false);
          }
        };
        await edits(next, true);
        await answers(next, edited);
      };
      await go({ state: a.empty, read: [], ops: [], mails, void: new Set(), asked: new Map(), known: new Set() }, 0, false, false);
    }
  }
  return { cases, violations };
}

/** The violations that no longer show when any one step is left out. */
function shortest(violations: Violation[]): Violation[] {
  const key = (inv: number, setting: string, ops: string[]) => `${inv} ${setting}: ${ops.join('; ')}`;
  const seen = new Set(violations.map((v) => key(v.inv, v.setting, v.ops)));
  return violations.filter((v) => !v.ops.some((_, i) => seen.has(key(v.inv, v.setting, v.ops.filter((__, j) => j !== i)))));
}
/** One of each kind for reading: the settings, the doubt and confirmation or reminder left out. */
function kinds(violations: Violation[]): string[] {
  const groups = new Map<string, Violation[]>();
  for (const v of violations) {
    const kind = `${v.inv} ${v.ops.join('; ').replace(/ \(doubtful\)/g, '').replace(/remind/g, 'confirm')} ${v.what}`;
    groups.set(kind, [...(groups.get(kind) ?? []), v]);
  }
  return [...groups.values()].map((g) => `${g.length}x ${show(g[0])}`);
}
const show = (v: Violation) => `[${v.inv}] ${v.ops.join('; ')} -> ${v.what} (${v.setting}) | ${v.rows.map((r) => [startOf(r)?.slice(5) ?? 'no day', r.change, r.needs_check || null, r.status === 'open' ? null : r.status, r.owner_edited ? 'edited' : null].filter(Boolean).join(' ')).join(', ')}`;

test(`every sequence of up to ${MAX} mails keeps every appointment`, async () => {
  const a = app();
  const { cases, violations } = await check(a);
  const by = new Map<string, Violation[]>();
  for (const v of violations) {
    const name = EXCEPTIONS.find((e) => e.fits(v))?.name ?? 'NOT EXPECTED';
    by.set(name, [...(by.get(name) ?? []), v]);
  }
  const unexpected = shortest(by.get('NOT EXPECTED') ?? []).sort((x, y) => x.ops.length - y.ops.length);
  if (LARGE) process.stdout.write([`${cases} cases, ${a.steps()} steps`, ...[...by].map(([name, vs]) => `${name}: ${vs.length}`), `shortest: ${unexpected.length}`, ...kinds(unexpected)].join('\n') + '\n');
  expect(unexpected.slice(0, 20).map(show)).toEqual([]);
  if (LARGE) expect(EXCEPTIONS.filter((e) => !by.has(e.name)).map((e) => e.name)).toEqual([]); // one that no longer happens leaves the list
}, 3_600_000);
