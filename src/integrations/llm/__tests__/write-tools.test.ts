import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { alerts, cashLog, wishlist } from '@/data/schema';
import { DEMO_NOW } from '@/lib/clock';
import { affordHome, at } from '@/test-utils/affordHome';
import { registry, runTool, type ToolCtx } from '../tools';
import '../tools/write';

// Phase 8 Task 3 (phone spec §13.3): the only three writes chat may make, each idempotent; the loop asks first.
const { db } = makeTestDb();
const ctx: ToolCtx = { db, now: DEMO_NOW, payday: 24, lang: 'nl' };
beforeAll(() => seedDemo(db, null));
const later = (s: number): ToolCtx => ({ ...ctx, now: new Date(DEMO_NOW.getTime() + s * 1000) });
const run = async (name: string, args: object, c = ctx) => {
  const r = await runTool(name, JSON.stringify(args), c);
  if (!r.ok) throw new Error(r.error);
  return JSON.parse(r.json);
};

test('the three write tools are flagged, and nothing else is', () => {
  expect([...registry.values()].filter((d) => d.write).map((d) => d.name).sort()).toEqual(['acknowledge_alert', 'add_to_wishlist', 'log_cash']);
});

test('add_to_wishlist parks the wish and is idempotent within a minute', async () => {
  const before = (await db.select().from(wishlist)).length;
  const a = await run('add_to_wishlist', { label: 'Koptelefoon', amount_cents: 24900 });
  const b = await run('add_to_wishlist', { label: 'Koptelefoon', amount_cents: 24900 }, later(30));
  expect(a).toEqual({ done: true, id: expect.any(Number) });
  expect(b.id).toBe(a.id);
  expect((await db.select().from(wishlist)).length).toBe(before + 1);
  const c = await run('add_to_wishlist', { label: 'Koptelefoon', amount_cents: 24900 }, later(90));
  expect(c.id).not.toBe(a.id);
});

test('add_to_wishlist gives a wish the day it comes up, as the sheet does (P-19, C-64)', async () => {
  const h = await affordHome({ balance: 120000 });
  await h.paid('2026-09-24');
  await h.cost('Huur', 100000, 1, {}, '2026-10-01');
  await h.groceries('2026-10-05', 100000);
  const c: ToolCtx = { db: h.db, now: at('2026-10-14'), payday: 24, lang: 'nl' };
  for (const amount_cents of [70000, 20000, 600000]) await run('add_to_wishlist', { label: 'Bank', amount_cents }, c);
  // 1.000 left for 10 days: 700 is too much of it, and fits from payday on. 200 fits today: after a week, on the owner's own day. 6.000 fits nowhere: two weeks, a day that the reminders move.
  expect((await h.db.select().from(wishlist)).map((w) => [w.fitsOn, w.decideAfter])).toEqual([['2026-10-24', '2026-10-24'], [null, '2026-10-21'], ['2026-10-28', '2026-10-28']]);
});

test('log_cash is once per run (same instant); a second identical purchase later is a new one', async () => {
  const a = await run('log_cash', { amount_cents: 450, category: 'koffie', note: 'markt' });
  const b = await run('log_cash', { amount_cents: 450, category: 'koffie', note: 'markt' });
  expect(b.id).toBe(a.id);
  expect((await run('log_cash', { amount_cents: 450, category: 'koffie', note: 'markt' }, later(3600))).id).not.toBe(a.id);
  const rows = (await db.select().from(cashLog)).filter((r) => r.id === a.id);
  expect(rows[0]).toEqual(expect.objectContaining({ amountCents: 450, source: 'chat', note: 'markt' }));
  expect((await run('log_cash', { amount_cents: 450, category: 'koffie' })).id).not.toBe(a.id);
  expect(await runTool('log_cash', '{"amount_cents":450,"category":"nope"}', ctx)).toEqual({ ok: false, error: expect.stringContaining('unknown category nope') });
});

test('acknowledge_alert marks it read, again without harm; an unknown id is an error', async () => {
  const [open] = await db.select().from(alerts);
  expect(await run('acknowledge_alert', { id: open.id })).toEqual({ done: true, id: open.id });
  expect(await run('acknowledge_alert', { id: open.id })).toEqual({ done: true, id: open.id });
  expect((await db.select().from(alerts)).find((a) => a.id === open.id)!.acknowledgedAt).not.toBeNull();
  expect(await runTool('acknowledge_alert', '{"id":99999}', ctx)).toEqual({ ok: false, error: expect.stringContaining('no alert 99999') });
});

test('arguments outside the limits are refused before anything is written', async () => {
  expect((await runTool('add_to_wishlist', '{"label":"","amount_cents":100}', ctx)).ok).toBe(false);
  expect((await runTool('add_to_wishlist', '{"label":"x","amount_cents":-5}', ctx)).ok).toBe(false);
  expect((await runTool('log_cash', JSON.stringify({ amount_cents: 100, category: 'koffie', note: 'x'.repeat(121) }), ctx)).ok).toBe(false);
});
