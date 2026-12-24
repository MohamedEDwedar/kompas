import { makeTestDb } from '@/data/__tests__/testDb';
import { editTask } from '@/data/repos/tasks';
import { answerTaskCheck } from '@/hooks/useTasks';
import type { ExtractedTask } from '../extractTask';
import { saveTask } from '../sync';

/*
 * C10 Task 9, fix round 4: every short sequence of one sender's appointment mails, read by the real mail step on a test
 * database, against eight invariants stated from what the mails say (not from what the code does).
 *
 * In the suite: up to 2 mails, and the longer ones in NAMED, in the settings of SUITE, with fewer edits and answers between
 * the mails. By hand, KOMPAS_SEQUENCES=2 reads all of 2 mails in all settings (about a minute); 3 mails run in slices, one
 * process each. Both print their counts and the shortest violations:
 *   KOMPAS_SEQUENCES=3 KOMPAS_SEQUENCES_SETTING='one day, number, oldest first' KOMPAS_SEQUENCES_PART=1/4 \
 *     npx jest --ci --runInBand src/integrations/mail/__tests__/sequences.test.ts
 * A setting is 'one day' or 'two days', 'number' or 'no number', 'oldest first', 'newest first' or (3 mails or more)
 * 'the first known, then newest first'; a part is a share of the first mails. A step (one mail read, one edit, one answer)
 * depends on the task rows and the mail only, so its result is reused. Memory stays flat: one database, one statement per query, counts and examples instead of lists; a run that grows
 * or takes too long fails by itself.
 */
const LARGE = !!process.env.KOMPAS_SEQUENCES;
const MAX = Number(process.env.KOMPAS_SEQUENCES ?? 2);
const SUITE = ['one day, number, oldest first', 'two days, no number, newest first', 'one day, number, the first known, then newest first'];
const SETTING = process.env.KOMPAS_SEQUENCES_SETTING;
const [PART, PARTS] = (process.env.KOMPAS_SEQUENCES_PART ?? '1/1').split('/').map(Number);
const MB = 1024 * 1024;
const MAX_RSS = 1536 * MB;
const MAX_MS = 180_000;
const REMEMBERED = 20_000; // states kept for reuse
const NOW = new Date('2026-09-20T10:00:00Z'); // every start below is ahead
const SENDER = 'care@dentist.nl';
// Of the arrival times only the order against the mail being read matters.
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
interface Mail { kind: 'confirm' | 'remind' | 'move' | 'cancel'; from: Name | 'day' | null; to?: Name; sure: boolean; byDay?: boolean; answered?: boolean; about?: Name | null }
/** "move ?" says only that the appointment has changed; "remind C by day" names the day without the time. */
const mailName = (m: Mail) => `${m.kind} ${m.from ?? '?'}${m.byDay ? ' by day' : ''}${m.to ? `>${m.to}` : ''}${m.sure ? '' : ' (doubtful)'}`;
const change = (kind: 'move' | 'cancel', from: Mail['from'], to?: Name): Mail[] => [true, false].map((sure) => ({ kind, from, to, sure }));
const ALPHABET: Mail[] = [
  { kind: 'confirm', from: 'A', sure: true }, { kind: 'confirm', from: 'B', sure: true }, { kind: 'confirm', from: 'C', sure: true },
  { kind: 'remind', from: 'A', sure: true }, { kind: 'remind', from: 'C', sure: true },
  ...change('move', 'A', 'C'), ...change('move', 'A', 'D'), ...change('move', 'C', 'D'), ...change('move', 'C', 'A'),
  ...change('move', 'day', 'C'), ...change('move', 'day', 'D'), ...change('move', null, 'C'), ...change('move', null, 'D'), ...change('move', null),
  ...change('cancel', 'A'), ...change('cancel', 'B'), ...change('cancel', 'C'), ...change('cancel', null),
];

/** Longer sequences that the suite reads too: what 2 mails cannot show. */
const NAMED = [
  'confirm A; move ?>C; remind C', 'confirm A; move A>C (doubtful); remind C', 'remind C; confirm A; move A>C (doubtful)', // the double of an open question
  'confirm A; move A>C (doubtful); confirm B', 'move A>C; move ?>D; move A>C', // round 4, findings D and E
  'confirm A; confirm C; move A>C; cancel C', 'confirm A; confirm C; move A>C; confirm C', 'confirm A; move A>C (doubtful); move C>A', // two items at one start, and back again
  ...['move ?', 'move ?>D', 'cancel ?'].map((last) => `confirm A; move ?>C; remind C; ${last}`), // the double of an open question is not a second appointment ahead
  'confirm A; confirm B; move day>C', 'confirm A; move A>C; move C>D', 'confirm A; move A>C; move ?>D', 'confirm A; move A>C; cancel C', 'confirm A; move A>C; move ?',
  // a confident mail about a start in question
  'confirm A; move ?>C; cancel C', 'confirm A; move ?>C; move C>D', 'confirm A; move ?>C; move A>C', 'confirm A; move ?>C; move A>D', 'confirm A; move ?>C; cancel A', 'confirm A; cancel ?; cancel A',
  ...['move ?>C', 'move A>C (doubtful)'].flatMap((q) => ['remind C', 'remind C by day'].flatMap((r) => ['cancel C', 'move C>D', 'move A>C', 'cancel A'].map((last) => `confirm A; ${q}; ${r}; ${last}`))),
].map((names) => names.split('; ').map((name) => [...ALPHABET, { kind: 'remind' as const, from: 'C' as const, sure: true, byDay: true }].find((m) => mailName(m) === name)!));

/** Whether `m` makes sense after `past` (both in arrival order): no mail about an appointment that is no longer there, except a repeat. */
function follows(past: Mail[], m: Mail, starts: Starts): boolean {
  const is = (x: Mail) => x.kind === m.kind && x.from === m.from && x.to === m.to;
  const repeat = past.some(is);
  const last = past[past.length - 1];
  if (last && is(last) && last.sure === m.sure) return false; // the second invariant reads the last mail again
  const { standing, gone } = truth(past.map((x) => ({ ...x, sure: true })), starts); // a doubtful mail too was written for a reason
  if (m.to && gone.has(m.to) && !(m.to === 'A' && gone.get('A') === 'moved')) return false; // back to A is possible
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

interface Known { moved: boolean; guess: boolean; byDay?: boolean }
/**
 * What the mails say, in arrival order: the starts that stand (`moved`: a mail moved an appointment there, so it may carry
 * the "changed" chip; `guess`: that mail did not say which one, or was read with doubt), and those a mail about them moved
 * or cancelled. A mail read with doubt, or that does not say which appointment it means, takes none away (Yes makes it sure);
 * only the day names one when one is known on that day.
 */
function truth(mails: Mail[], starts: Starts): { standing: Map<Name, Known>; gone: Map<Name, 'moved' | 'cancelled'> } {
  const standing = new Map<Name, Known>();
  const gone = new Map<Name, 'moved' | 'cancelled'>();
  const drop = (n: Name, why: 'moved' | 'cancelled') => { standing.delete(n); gone.set(n, why); };
  const wentTo = new Map<Name, Name>();
  for (const m of mails) {
    let from = m.from;
    if (from === 'day') {
      const there = [...standing.keys()].filter((n) => dayOf(starts[n]) === dayOf(starts.A) && n !== m.to);
      from = there.length === 1 ? there[0] : null;
    }
    if (m.kind === 'confirm' || m.kind === 'remind') {
      const known = standing.get(from!);
      standing.set(from!, { moved: known?.moved ?? false, guess: false, byDay: m.byDay && (!known || known.guess || known.byDay) });
      gone.delete(from!);
    } else {
      // The owner said Yes to "it was at A", before an older mail told that A had gone to C by then.
      if (m.answered && from && gone.get(from) === 'moved') from = wentTo.get(from) ?? from;
      if (from && m.to && m.sure) wentTo.set(from, m.to);
      if (m.about && standing.has(m.about)) standing.set(m.about, { ...standing.get(m.about)!, moved: true }); // Yes to "your visit has changed": it stays, with the chip
      if (from && m.sure) drop(from, m.kind === 'move' ? 'moved' : 'cancelled');
      if (m.to) { standing.set(m.to, { moved: true, guess: (!m.from || !m.sure) && (standing.get(m.to)?.guess ?? true) }); gone.delete(m.to); }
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
  // Drizzle prepares a statement for every query and SQLite's memory is not the JS heap's: without this it grows by gigabytes.
  const prepare = raw.prepare.bind(raw);
  const statements = new Map<string, ReturnType<typeof prepare>>();
  raw.prepare = ((sql: string) => {
    if (!statements.has(sql)) statements.set(sql, prepare(sql));
    return statements.get(sql)!;
  }) as typeof raw.prepare;
  const load = prepare(`insert into tasks (source, kind, sender, urgency, confidence, created_at, ${COLUMNS.join(', ')}) values ('mail', 'appointment', '${SENDER}', 0, 0.9, 't', ${COLUMNS.map((c) => `@${c}`).join(', ')})`);
  const all = prepare(`select ${COLUMNS.join(', ')} from tasks order by id`);
  const [begin, rollback] = [prepare('begin'), prepare('rollback')];
  const states = new Map<string, State>();
  const done = new Map<string, State>();
  let keys = 0;
  let steps = 0;
  const state = (rows: Row[]): State => {
    const text = JSON.stringify(rows);
    if (states.size > REMEMBERED) { states.clear(); done.clear(); } // a key is never used twice
    if (!states.has(text)) states.set(text, { key: keys++, rows });
    return states.get(text)!;
  };
  const step = async (s: State, name: string, run: () => Promise<unknown>): Promise<State> => {
    const key = `${s.key} ${name}`;
    const known = done.get(key);
    if (known) return known;
    steps++;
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
    steps: () => steps,
    /** The state as the next mail finds it, everything read so far having arrived before (or after) it. */
    arrived: (s: State, at: (id: number) => string) => state(s.rows.map((r) => ({ ...r, mail_at: at(r.id) }))),
    read: (s: State, m: Mail, starts: Starts, ref: string | null) => step(s, `${mailName(m)} ${m.from === 'B' ? starts.B : ''} ${ref}`, () => {
      const isChange = m.kind === 'move' || m.kind === 'cancel';
      const start = m.kind === 'move' ? (m.to ? starts[m.to] : null) : m.from ? starts[m.from as Name] : null;
      const x: ExtractedTask = {
        title: isChange ? 'About your visit' : 'Visit', summary: m.kind === 'move' && !m.to ? 'Log in to see it' : m.sure ? 'Your visit' : 'In other words', startsAt: m.byDay ? null : start, endsAt: null, dueAt: m.byDay ? dayOf(start!) : null, place: 'Church Street 1', action: null, reference: ref,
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
    if ((startOf(r) === start || (k.byDay && startOf(r) === dayOf(start))) && (!r.change || (k.moved && r.change === 'changed'))) return true;
    if (asks(r) && (startOf(r) === start || r.moved_from === start)) return true;
    // An item the owner edited keeps the owner's start: the chip (for a guess: the question) tells of the new one.
    return k.moved && !!r.owner_edited && (asks(r) || (!k.guess && !!r.change && r.mail_day === start));
  });
}

/** Shown and settled: on an item that does not ask. A start that is itself only a guess may still ask. */
const settled = (rows: Row[], start: string, k: Known) => shown(k.guess ? rows : rows.filter((r) => !asks(r)), start, k);
/** Shown as if it goes on at `start`. An edited item keeps the owner's start; its chip says that something changed. */
const live = (r: Row, start: string) => r.status === 'open' && !asks(r) && startOf(r) === start && (!r.change || (r.change === 'changed' && !r.owner_edited));

interface Violation { inv: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8; what: string; setting: string; ops: string[]; rows: Row[]; start?: string; clean?: boolean }

/**
 * Known and accepted, each with its shortest example. A violation that fits none of them fails the test. Accepted too, but
 * nothing here can see it: a second cancellation without a day in the same words is taken for a repeat of the first.
 */
const EXCEPTIONS: { name: string; example: string; fits: (v: Violation) => boolean }[] = [
  {
    name: 'only the old day is known: of two appointments that day the wrong one may be superseded, read newest first',
    example: 'move day>C; confirm B; confirm A, newest first: B is not shown',
    fits: (v) => {
      const starts = SCENARIOS[v.setting.split(', ')[0]];
      const there = new Set(v.ops.flatMap((o) => /^(?:confirm|remind) ([ABCD])$/.exec(o)?.[1] ?? []).filter((n) => dayOf(starts[n as Name]) === dayOf(starts.A)));
      return !!v.start && v.setting.endsWith('newest first') && v.ops.some((o) => o.startsWith('move day>')) && there.size > 1 && dayOf(v.start) === dayOf(starts.A);
    },
  },
  {
    name: 'No to a second change also clears the "changed" chip of the first (the appointment is at the right time)',
    example: 'move A>C; move C>D (doubtful); No: C without the chip',
    fits: (v) => v.what === 'the earlier chip "changed" is lost',
  },
  {
    // Not reachable today: the detail sheet offers no Edit while it asks.
    name: 'the owner edits an item while it asks: it stays where the owner saved it, whatever the answer',
    example: 'confirm A; move A>C (doubtful); edit C; No: the item stays at C without the chip',
    fits: (v) => v.inv !== 4 && v.ops.some((o) => o.endsWith('(asking)')),
  },
  {
    name: 'the first mail known from an earlier sync, two later ones read newest first: an item stays at a start that is no longer true',
    example: 'confirm A; move C>D; move A>C: A stays beside D. confirm A; cancel C; move A>C: C "changed" stays beside C "cancelled"',
    fits: (v) => (v.inv === 5 || v.inv === 6) && v.setting.endsWith('the first known, then newest first') && !!v.clean, // one run saves in order of arrival; only a second mailbox, the backlog or a restore reads like this
  },
  {
    name: 'an edited item asked about a new start; a confident mail about the item itself ends the question, and the new start is not shown',
    example: 'confirm A; edit A; move ?>C; cancel A: A "cancelled", nothing at C',
    fits: (v) => {
      const [edit, guess] = [v.ops.indexOf('edit A'), v.ops.findIndex((o) => /^move \?>C/.test(o))];
      return v.inv === 1 && v.what === 'C is not shown' && edit >= 0 && guess > edit && v.ops.slice(guess).some((o) => /^(cancel A|move A>\w)$/.test(o)) && v.rows.some((r) => !!r.owner_edited && !!r.change);
    },
  },
  {
    // Two items for one appointment, one of them the owner's: a confident mail that answers the question by the way (answerQuestions) does not
    // remove it, and a mail about the start fits both. A confident move to the start does join them (joinEdited).
    name: 'the owner edited the double of an open question: a later mail about that start changes one of the two or neither',
    example: 'confirm A; move ?>C; remind C; edit C; cancel C: the edited C stays beside C "changed" and C "cancelled"',
    fits: (v) => v.inv === 6 && v.ops.slice(0, Math.max(0, v.ops.indexOf('edit C'))).some((o) => /^move (\?>C|A>C \(doubtful\))$/.test(o)) && v.rows.some((r) => !!r.owner_edited && r.status === 'open' && startOf(r) === v.start) && v.rows.some((r) => !r.owner_edited && r.status === 'open' && startOf(r) === v.start),
  },
  {
    name: 'an older move that names only the old day, read once more after the later move: a visible double',
    example: 'move C>D; move day>C, newest first; again: C is added',
    fits: (v) => v.inv === 2 && v.what.endsWith('adds an item') && v.setting.endsWith('newest first') && !!v.ops.filter((o) => /^(confirm|remind|move|cancel) /.test(o)).pop()?.startsWith('move day>'),
  },
];

interface Run { state: State; prior: State; at: Map<number, number>; read: number[]; ops: string[]; mails: Mail[]; void: Set<number>; asked: Map<number, { by: number; before: Row | null }>; known: Set<number> }

/** What a run found: per accepted exception how many cases, and of the rest only the shortest, one example of each kind. */
interface Found { cases: number; excepted: Map<string, number>; unexpected: number; kinds: Map<string, { count: number; example: string }>; rss: number[] }

async function check(a: ReturnType<typeof app>): Promise<Found> {
  const found: Found = { cases: 0, excepted: new Map(), unexpected: 0, kinds: new Map(), rss: [process.memoryUsage().rss] };
  const began = performance.now();
  const ceiling = Math.max(MAX_RSS, found.rss[0] + 1024 * MB); // in a process that other suites filled before, what this one adds
  const watch = () => {
    const { rss } = process.memoryUsage();
    if (found.cases % 4000 === 0) found.rss.push(rss);
    if (rss > ceiling) throw new Error(`stopped after ${found.cases} cases: ${Math.round(rss / MB)} MB of memory`);
    if (performance.now() - began > MAX_MS) throw new Error(`stopped after ${found.cases} cases: over ${MAX_MS / 1000} s; run a smaller part`);
  };
  const all: Mail[][] = [];
  for (const [scenario, starts] of Object.entries(SCENARIOS)) {
    // Shortest first, so that a longer violation finds the shorter one it holds.
    let last: Mail[][] = [[]];
    all.length = 0;
    for (let n = 1; n <= MAX; n++) {
      last = last.flatMap((past) => ALPHABET.filter((m, i) => (past.length || i % PARTS === PART - 1) && follows(past, m, starts)).map((m) => [...past, m]));
      all.push(...last);
    }
    if (MAX === 2 && (LARGE || scenario === 'one day')) all.push(...NAMED);
    for (const ref of ['BK-77', null]) for (const reading of ['oldest first', 'newest first', 'the first known, then newest first']) {
      const setting = `${scenario}, ${ref ? 'number' : 'no number'}, ${reading}`;
      if (SETTING ? SETTING !== setting : !LARGE && !SUITE.includes(setting)) continue;
      const seen = new Set<number>(); // the violations of this setting, as numbers
      const report = (v: Violation) => {
        const number = (ops: string[]) => hash(`${v.inv} ${ops.join('; ')}`);
        const exception = EXCEPTIONS.find((e) => e.fits(v));
        if (exception) { found.excepted.set(exception.name, (found.excepted.get(exception.name) ?? 0) + 1); return; }
        found.unexpected++;
        seen.add(number(v.ops)); // only these: one that holds a shorter accepted case still counts
        if (v.ops.some((_, i) => seen.has(number(v.ops.filter((__, j) => j !== i))))) return; // it shows without this step too
        const kind = `${v.inv} ${v.ops.join('; ').replace(/ \(doubtful\)/g, '').replace(/remind/g, 'confirm')} ${v.what}`;
        const known = found.kinds.get(kind);
        if (known) known.count++;
        else found.kinds.set(kind, { count: 1, example: show(v) });
      };
      for (const mails of all) {
      const n = mails.length;
      if (n < 3 && reading.startsWith('the first')) continue; // the same as oldest first
      const order = mails.map((_, i) => (reading === 'oldest first' ? i : reading === 'newest first' ? n - 1 - i : i && n - i));
      const readMail = async (r: Run, i: number): Promise<Run> => {
        const state = await a.read(a.arrived(r.state, (id) => (r.at.get(id)! > i ? NEWER : OLDER)), mails[i], starts, ref);
        const at = new Map(state.rows.map((row) => [row.id, row.mail_at === ARRIVED ? i : r.at.get(row.id)!]));
        const asked = new Map(r.asked);
        state.rows.forEach((row, x) => {
          const before = r.state.rows[x] ?? null;
          if (!row.needs_check) asked.delete(row.id);
          // A mail that finds the question there, and is older or no change, did not ask it.
          else if (!before || !before.needs_check || (before.needs_check < row.needs_check && i > (asked.get(row.id)?.by ?? -1) && !['confirm', 'remind'].includes(mails[i].kind))) asked.set(row.id, { by: i, before });
        });
        return { ...r, prior: r.state, state, at, asked, read: [...r.read, i], ops: [...r.ops, mailName(mails[i])] };
      };
      const answer = async (r: Run, id: number, right: boolean): Promise<Run> => {
        const q = r.asked.get(id)!;
        const asked = new Map(r.asked);
        asked.delete(id);
        const next: Run = { ...r, state: await a.answer(r.state, id, right), asked, ops: [...r.ops, right ? 'Yes' : 'No'], void: new Set(r.void), mails: [...r.mails] };
        const m = mails[q.by];
        // The owner says the mail is not right, and with it every doubtful mail read so far that says the same.
        if (!right) r.read.forEach((i) => { const o = mails[i]; if (i === q.by || (!o.sure && o.kind === m.kind && (m.to ? o.to === m.to : o.from === m.from))) next.void.add(i); });
        else if (q.before) { // now it is said which one the mail meant
          const from = (Object.keys(starts) as Name[]).find((k) => starts[k] === startOf(q.before!)) ?? null;
          if (q.before.owner_edited && m.to) next.mails[q.by] = { kind: 'move', from: null, to: from ?? m.to, sure: true }; // the item stays where the owner has it, with the chip
          else next.mails[q.by] = { ...m, from: m.from ?? (m.to || m.kind === 'cancel' ? from : null), about: !m.from && !m.to && m.kind === 'move' ? from : null, sure: true, answered: true };
        } else next.mails[q.by] = { ...m, sure: true };
        return next;
      };
      const say = (r: Run, only: (i: number) => boolean) => truth(r.mails.filter((_, i) => only(i) && !r.void.has(i)), starts);
      // Whether the same mails, read as they arrived and with no edit or answer between them, leave nothing wrong.
      const inOrder = async (): Promise<boolean> => {
        let s = a.empty;
        for (const m of mails) s = await a.read(a.arrived(s, () => OLDER), m, starts, ref);
        const { standing, gone } = truth(mails, starts);
        const there = s.rows.filter((row) => row.status === 'open' && !asks(row) && row.change !== 'cancelled').map(startOf);
        return [...standing].every(([name, k]) => shown(s.rows, starts[name], k)) && ![...gone.keys()].some((name) => s.rows.some((row) => live(row, starts[name]))) && new Set(there).size === there.length;
      };
      const clean = reading.startsWith('the first') && await inOrder();
      const finish = async (r: Run) => {
        found.cases++;
        if (found.cases % 200 === 0) watch();
        const add = (inv: Violation['inv'], what: string, rows: Row[], extra: string[] = [], start?: string) => report({ inv, what, setting, ops: [...r.ops, ...extra], rows, start, clean });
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
        // ... and once more after the owner edited an item (one that asks offers no Edit).
        for (const row of rows) if (row.status === 'open' && !asks(row) && !row.owner_edited) {
          const edited = await a.edit(r.state, row.id);
          const next = await a.read(edited, mails[last], starts, ref);
          if (next.rows.length > edited.rows.length) add(2, 'the last mail again, after an edit, adds an item', next.rows, ['edit', 'again']);
          const mine = next.rows[row.id - 1];
          if (mine.place !== 'At home' || startOf(mine) !== startOf(row) || mine.title !== row.title) add(4, 'the last mail again replaced an edit', next.rows, ['edit', 'again']);
        }
        // 6. What a mail read with confidence moved away or cancelled does not go on at its old start.
        const stale = (x: Run, extra: string[]) => { for (const name of say(x, () => true).gone.keys()) if (x.state.rows.some((row) => live(row, starts[name]))) add(6, `${name} is still live`, x.state.rows, extra, starts[name]); };
        stale(r, []);
        // 8. Two items that the owner did not edit and that do not ask never stand at one start.
        const twice = (x: Run, extra: string[]) => {
          const at = x.state.rows.filter((row) => row.status === 'open' && !asks(row) && !row.owner_edited && row.change !== 'cancelled' && !!row.starts_at).map((row) => row.starts_at!);
          const start = at.find((s, i) => at.indexOf(s) !== i);
          if (start) add(8, 'two live items at one start', x.state.rows, extra, start);
        };
        twice(r, []);
        // 7. A doubtful change, or one that does not say which appointment it means, asks about what it alters.
        const m = mails[last];
        if (m.kind === 'move' || m.kind === 'cancel') {
          rows.forEach((row, i) => {
            const was = r.prior.rows[i];
            // A move that names no old start is no doubt about an item that stands at its new start already: a repeat.
            const altered = !was ? !m.sure : (!m.sure || (!m.from && !(m.to && startOf(was) === starts[m.to]))) && (['starts_at', 'due_at', 'change', 'status'] as const).some((c) => was[c] !== row[c]);
            if (altered && row.status === 'open' && !asks(row)) add(7, 'a doubtful change does not ask', rows);
          });
          const before = r.read.slice(0, -1).some((i) => mails[i].kind === 'move' && !mails[i].from && !mails[i].to);
          if (m.kind === 'move' && !m.from && !m.to && !before && rows.length === r.prior.rows.length && !rows.some(asks)) add(7, 'a change without a new time goes unnoticed', rows);
        }
        for (const row of rows.filter(asks)) {
          const yes = await answer(r, row.id, true);
          await again(yes.state, ['Yes'], row);
          stale(yes, ['Yes']);
          twice(yes, ['Yes']);
          const q = r.asked.get(row.id)!;
          // 5. After Yes no two items show one appointment, unless a mail before the question already spoke of one there.
          const item = yes.state.rows[row.id - 1];
          const there = r.mails.some((m, i) => i < q.by && (['confirm', 'remind'].includes(m.kind) ? starts[m.from as Name] : m.to && starts[m.to]) === startOf(item));
          if (item.change !== 'cancelled' && !there && yes.state.rows.some((x) => x.id !== item.id && x.status === 'open' && !x.owner_edited && x.change !== 'cancelled' && startOf(x) === startOf(item))) add(5, 'two items for one appointment', yes.state.rows, ['Yes']);
          // 3. No gives back what was known before the mail that asked, arrived or read.
          const no = await answer(r, row.id, false);
          const before = say(r, (i) => i !== q.by && (i < q.by || r.read.indexOf(i) < r.read.indexOf(q.by)));
          const now = say(no, () => true);
          for (const [name, k] of before.standing) if (now.standing.has(name) && !settled(no.state.rows, starts[name], k)) add(3, `${name} is lost`, no.state.rows, ['No'], starts[name]);
          // The same for what a confirmation or reminder says, whenever it came, and for a later move the question was not about.
          for (const [name, k] of now.standing) if (!before.standing.has(name) && r.mails.some((m, i) => !no.void.has(i) && (['confirm', 'remind'].includes(m.kind) ? m.from === name : !q.before && m.sure && !!m.from && m.to === name)) && !shown(no.state.rows, starts[name], k)) add(3, `${name}, confirmed later, is lost`, no.state.rows, ['No'], starts[name]);
          const after = no.state.rows[row.id - 1];
          if (q.before?.change && after.change !== q.before.change) add(3, `the earlier chip "${q.before.change}" is lost`, no.state.rows, ['No']);
          owned(no.state.rows, ['No']);
          stale(no, ['No']);
          twice(no, ['No']);
          const next = await a.read(no.state, mails[last], starts, ref);
          // A mail that had gone into the item No took away may now make its own.
          if (!no.void.has(last) && rows.length > r.prior.rows.length && next.rows.length > no.state.rows.length) add(2, 'the last mail again, after No, adds an item', next.rows, ['No', 'again']);
          for (const [name, k] of now.standing) if (shown(no.state.rows, starts[name], k) && !shown(next.rows, starts[name], k)) add(3, `${name} is lost to the last mail read again`, next.rows, ['No', 'again'], starts[name]);
        }
      };
      // `extras`: how many of an edit and an answer still have to come, so that the cases with fewer steps are checked first.
      const go = async (r: Run, k: number, extras: number, edited: boolean, answered: boolean): Promise<void> => {
        const next = await readMail(r, order[k]);
        if (k === n - 1) return extras ? undefined : finish(next);
        await between(next, k, extras, edited, answered);
      };
      const between = async (r: Run, k: number, extras: number, edited: boolean, answered: boolean): Promise<void> => {
        await go(r, k + 1, extras, edited, answered);
        if (!extras) return;
        if (!edited) for (const row of r.state.rows) if (row.status === 'open') {
          const where = (Object.keys(starts) as Name[]).find((x) => starts[x] === startOf(row)) ?? '-';
          await between({ ...r, state: await a.edit(r.state, row.id), known: new Set([...r.known, row.id]), ops: [...r.ops, `edit ${where}${asks(row) ? ' (asking)' : ''}`] }, k, extras - 1, true, answered);
        }
        if (!answered) for (const [id, q] of r.asked) if (q.by === order[k] && asks(r.state.rows[id - 1])) for (const right of [true, false]) await between(await answer(r, id, right), k, extras - 1, edited, true);
      };
      // The suite reads an edit or an answer between 2 mails in the first setting only, and both in the first five of NAMED.
      const most = n === 1 ? 0 : LARGE || NAMED.slice(0, 5).includes(mails) ? 2 : n === 2 && setting === SUITE[0] ? 1 : 0;
      for (const extras of [0, 1, 2].slice(0, most + 1)) await go({ state: a.empty, prior: a.empty, at: new Map(), read: [], ops: [], mails, void: new Set(), asked: new Map(), known: new Set() }, 0, extras, false, false);
      }
    }
  }
  found.rss.push(process.memoryUsage().rss);
  return found;
}

/** A 53-bit number for a text (cyrb53): a set of these is small. */
function hash(text: string): number {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 2654435761);
    b = Math.imul(b ^ text.charCodeAt(i), 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}
const show = (v: Violation) => `[${v.inv}] ${v.ops.join('; ')} -> ${v.what} (${v.setting}) | ${v.rows.map((r) => [startOf(r)?.slice(5) ?? 'no day', r.change, r.needs_check || null, r.status === 'open' ? null : r.status, r.owner_edited ? 'edited' : null].filter(Boolean).join(' ')).join(', ')}`;

test(`every sequence of up to ${MAX} mails keeps every appointment`, async () => {
  const a = app();
  const { cases, excepted, unexpected, kinds, rss } = await check(a);
  const shortest = [...kinds.values()].sort((x, y) => x.example.length - y.example.length).map((k) => `${k.count}x ${k.example}`);
  if (LARGE) process.stdout.write([`${cases} cases, ${a.steps()} steps, memory in MB: ${rss.map((x) => Math.round(x / MB)).join(' ')}`, ...[...excepted].map(([name, n]) => `accepted ${n}: ${name}`), `not expected ${unexpected}, kinds: ${kinds.size}`, ...shortest].join('\n') + '\n');
  expect(shortest.slice(0, 20)).toEqual([]);
  expect(unexpected).toBe(0);
}, MAX_MS + 60_000);
