import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { cycleFor } from '@/engine/cycle';
import { DEMO_NOW } from '@/lib/clock';
import { addDays } from '@/lib/dateMath';
import questions from '../../../../tests/fixtures/llm/chat/eval.json';
import { runChat, type ChatEvent } from '../chat';
import { explainWhereMoneyWent, narrationInput } from '../narration';
import { setTaskConfig } from '@/integrations/model';
import { amountsIn } from '../validateNumbers';

// Phase 8 Task 11 (build spec §27.8): the chat and narration against a real provider, on the demo database. Opt-in —
// it costs tokens: `npx tsx tools/llm-eval.ts --task chat|narration --key … --model … [--base-url …] [--corrupt]`
// sets KOMPAS_LLM_EVAL and the provider through the environment. Plain `npx jest` skips it.
jest.mock('../secrets', () => ({ getApiKey: async () => process.env.LLM_KEY ?? null }));
const on = process.env.KOMPAS_LLM_EVAL === '1' ? describe : describe.skip;
jest.setTimeout(10 * 60_000);

async function demoDb() {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const cfg = { providerId: process.env.LLM_PROVIDER ?? 'custom', baseUrl: process.env.LLM_BASE_URL ?? '', model: process.env.LLM_MODEL ?? '' };
  for (const task of ['chat', 'explain'] as const) await setTaskConfig(db, task, cfg);
  return db;
}
const cites = (text: string, cents: number[]) => amountsIn(text).some((a) => cents.some((c) => a === c || a === Math.round(c / 100) * 100));

on('LLM eval', () => {
  test('chat: the right tool, and the tool\'s amount in the answer', async () => {
    const db = await demoDb();
    let tool = 0;
    let amount = 0;
    for (const x of questions) {
      const events: ChatEvent[] = [];
      const text = await runChat(db, x.q, { ctx: { db, now: DEMO_NOW, payday: 24, lang: 'nl' }, onEvent: (e) => { events.push(e); if (e.type === 'confirm') e.resolve(false); } }).catch((e) => `ERROR ${String(e)}`);
      const used = events.flatMap((e) => (e.type === 'tool_call' ? [e.name] : []));
      const okTool = used.some((u) => x.tools.includes(u));
      const okAmount = cites(text, x.cents);
      tool += Number(okTool);
      amount += Number(okAmount);
      console.log(`${okTool ? '✓' : '✗'} tool ${okAmount ? '✓' : '✗'} amount · ${x.q}\n    tools: ${used.join(', ') || '—'}\n    ${text.replace(/\s+/g, ' ').slice(0, 220)}`);
    }
    console.log(`chat: tool chosen correctly ${tool}/${questions.length}, amount cited ${amount}/${questions.length}`);
  });

  test('narration: validated for the last three demo cycles (--corrupt: an invented amount must be rejected)', async () => {
    const db = await demoDb();
    const corrupt = process.env.LLM_CORRUPT === '1';
    let validated = 0;
    let cycle = cycleFor(24, DEMO_NOW);
    for (let i = 0; i < 3; i++) {
      const previous = cycleFor(24, new Date(`${addDays(cycle.start, -1)}T12:00:00Z`));
      const input = await narrationInput(db, cycle, previous);
      const llm = corrupt ? async () => 'Je gaf € 12.345,67 uit aan niets.' : undefined;
      const prose = await explainWhereMoneyWent(db, input, 'nl', llm);
      validated += Number(prose != null);
      console.log(`${prose ? '✓' : '✗'} ${cycle.start}: ${(prose ?? '(discarded: the screen keeps its numbers)').slice(0, 300)}`);
      cycle = previous;
    }
    console.log(`narration: validated ${validated}/3${corrupt ? ' (corrupt run: expect 0/3)' : ''}`);
    if (corrupt) expect(validated).toBe(0);
  });
});
