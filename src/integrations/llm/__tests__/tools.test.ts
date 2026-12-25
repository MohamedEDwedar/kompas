import { z } from 'zod';
import { defineTool, registry, runTool, assertMinimised, envelope, toolSpecs, cycleAt } from '../tools';

// Phase 8 Task 1 (phone spec §4.2, §13; build spec §27.7): every tool result is minimised and carries as_of + cycle.
const ctx = { db: {} as never, now: new Date('2026-09-13T12:00:00+02:00'), payday: 24, lang: 'nl' as const };

test('assertMinimised rejects IBANs, forbidden keys and dumps', () => {
  expect(() => assertMinimised({ a: 'NL91ABNA0417164300' })).toThrow(/IBAN/);
  expect(() => assertMinimised({ a: 'NL91 ABNA 0417 1643 00' })).toThrow(/IBAN/);
  expect(() => assertMinimised({ counterpartyName: 'x' })).toThrow(/forbidden/);
  expect(() => assertMinimised({ textSource: 'huur' })).toThrow(/forbidden/); // the masked bank text of the translation
  expect(() => assertMinimised({ nested: [{ description_raw: 'x' }] })).toThrow(/forbidden/);
  expect(() => assertMinimised({ rows: new Array(201).fill(1) })).toThrow(/200/);
  expect(() => assertMinimised({ rows: [{ merchant: 'Lidl', amount_cents: -3418 }] })).not.toThrow();
});
test('envelope adds as_of and the cycle; cycleAt walks back', () => {
  expect(envelope(ctx, 0, { x: 1 })).toEqual({ x: 1, as_of: ctx.now.toISOString(), cycle: { start: '2026-08-24', end: '2026-09-23' } });
  expect(cycleAt(ctx, -1)).toMatchObject({ start: '2026-07-24', end: '2026-08-23' });
});
test('runTool validates args with zod and returns JSON', async () => {
  registry.clear();
  defineTool({ name: 'echo', description: 'd', input: z.object({ n: z.number().int().min(1) }), run: async (a) => ({ n: a.n }) });
  expect(await runTool('echo', '{"n":2}', ctx)).toEqual({ ok: true, json: '{"n":2}' });
  expect((await runTool('echo', '{"n":0}', ctx)).ok).toBe(false);
  expect((await runTool('echo', 'not json', ctx)).ok).toBe(false);
  expect((await runTool('nope', '{}', ctx)).ok).toBe(false);
  expect(toolSpecs()[0]).toMatchObject({ name: 'echo', parameters: { type: 'object', properties: { n: { type: 'integer' } } } });
});
test('runTool refuses results that fail minimisation, and a tool that throws', async () => {
  registry.clear();
  defineTool({ name: 'leak', description: 'd', input: z.object({}), run: async () => ({ iban: 'NL91ABNA0417164300' }) });
  defineTool({ name: 'boom', description: 'd', input: z.object({}), run: async () => { throw new Error('db'); } });
  expect(await runTool('leak', '{}', ctx)).toEqual({ ok: false, error: expect.stringMatching(/forbidden/) });
  expect(await runTool('boom', '{}', ctx)).toEqual({ ok: false, error: expect.stringMatching(/db/) });
});

// Phase 8 Task 5: the tools use the cycle Today shows — snapped to the salary's real date when one is known.
test('cycleAt follows the salary dates when the context has them', () => {
  const { cycleAt: at } = require('../tools') as typeof import('../tools');
  const base = { db: null as never, now: new Date('2026-09-13T12:00:00Z'), payday: 24, lang: 'nl' as const };
  expect(at(base, 0).start).toBe('2026-08-24');
  expect(at({ ...base, salaryDates: ['2026-08-21'] }, 0).start).toBe('2026-08-21');
  expect(at({ ...base, payday: null }, 0).start).toBe('2026-09-01');
});
