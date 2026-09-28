import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeTestDb } from '@/data/__tests__/testDb';
import { bandsFor } from '../../bands';
import { classify } from '../../index';
import { activeProvider } from '../../registry';
import type { Answer, ClassifierState } from '../../types';
import { AREAS, type EvalArea } from '../areas';
import { actAt, liveAsk, runEval, type Ask, type RecordedResponse } from '../run';

// Task 9 (Jev everywhere): the calibration run behind tools/jev-eval.ts. Opt-in — plain `npx jest` skips it.
//   KOMPAS_JEV_EVAL=live      asks the classifier for every case (key from KOMPAS_TYPESAFE_KEY, never written
//                             anywhere); JEV_RECORD=1 also rewrites the areas' *.answers.json with the answers
//   KOMPAS_JEV_EVAL=offline   reports on the recorded answers, no call
// JEV_AREAS limits the areas (comma-separated ids); JEV_REPORT is where the JSON report goes. Every live call is
// logged in llm_calls of an in-memory test database (makeTestDb), never the app's.

const MODE = process.env.KOMPAS_JEV_EVAL;
const on = MODE === 'live' || MODE === 'offline' ? describe : describe.skip;
jest.setTimeout(30 * 60_000);

const FIXTURES = path.join(process.cwd(), 'tests/fixtures/jev');
const CANDIDATES = [0.75, 0.8, 0.85, 0.9];
const PER_CASE_PARALLEL = 4;

/** Node's own HTTP through the environment's proxy (jest's global fetch is React Native's). */
function nodeFetch(onBody: (body: unknown) => void): typeof fetch {
  const f = jest.requireActual('node-fetch');
  const { HttpsProxyAgent } = jest.requireActual('https-proxy-agent');
  const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy;
  const agent = proxy ? new HttpsProxyAgent(proxy) : undefined;
  return (async (url: string, init: object) => {
    const res = await f(url, { ...init, agent });
    const text = await res.clone().text();
    try {
      onBody(JSON.parse(text));
    } catch {
      // not JSON: the adapter reports it
    }
    return res;
  }) as unknown as typeof fetch;
}

/** One request per case, the case's state at the root, as the call site asks. */
const perCaseAsk = (ask: (state: unknown, id: string, q: unknown) => Promise<Answer>): Ask => async (req) => {
  const ids = Object.keys(req.questions);
  const out: Record<string, Answer> = {};
  for (let i = 0; i < ids.length; i += PER_CASE_PARALLEL) {
    const part = ids.slice(i, i + PER_CASE_PARALLEL);
    const got = await Promise.all(part.map((id) => ask((req.state as Record<string, unknown>)[id], id, req.questions[id])));
    part.forEach((id, j) => (out[id] = got[j]));
  }
  return out;
};

async function askLive(area: EvalArea, key: string): Promise<{ recorded: RecordedResponse; calls: number; models: string[] }> {
  const { db } = makeTestDb();
  const answers: Record<string, unknown> = {};
  const models = new Set<string>();
  let calls = 0;
  const f = nodeFetch((body) => {
    calls++;
    const b = body as { model?: string; answers?: Record<string, unknown> };
    if (b.model) models.add(b.model);
    Object.assign(answers, b.answers ?? {});
  });
  const task = area.set.task ?? area.id;
  const ask: Ask = area.perCase
    ? perCaseAsk(async (state, id, q) => (await classify(db, { task, promptVersion: 'eval', state: state as ClassifierState, questions: { [id]: q as never } }, { key, fetch: f }))[id])
    : liveAsk(db, task, { key, fetch: f });
  await runEval(area.set, area.question, ask);
  const ids = new Set(area.set.cases.map((c) => c.id));
  const kept = Object.fromEntries(Object.entries(answers).filter(([id]) => ids.has(id)).sort(([a], [b]) => Number(a.slice(1)) - Number(b.slice(1))));
  return { recorded: { provider: activeProvider().id, model: [...models].join(', '), answers: kept }, calls, models: [...models] };
}

on('Jev calibration run', () => {
  test('every area', async () => {
    const only = (process.env.JEV_AREAS ?? '').split(',').filter(Boolean);
    const key = process.env.KOMPAS_TYPESAFE_KEY ?? '';
    if (MODE === 'live' && !key) throw new Error('KOMPAS_TYPESAFE_KEY is not set');
    const report = [];
    let totalCalls = 0;
    for (const area of AREAS.filter((a) => !only.length || only.includes(a.id))) {
      let recorded = area.answers;
      if (MODE === 'live') {
        const live = await askLive(area, key);
        totalCalls += live.calls;
        recorded = live.recorded;
        if (process.env.JEV_RECORD === '1') {
          const file = {
            _note: `Recorded live from TypeSafe Jev (${live.models.join(', ')}) on ${new Date().toISOString().slice(0, 10)} by tools/jev-eval.ts (Task 9): the answers only, in the provider's response shape. Re-record with \`npx tsx tools/jev-eval.ts --record\`.`,
            ...recorded,
          };
          const { answers, ...top } = file;
          const line = ([k, v]: [string, unknown], pad: string) => `${pad}${JSON.stringify(k)}: ${JSON.stringify(v)}`;
          const text = `{\n${Object.entries(top).map((e) => line(e, '  ')).join(',\n')},\n  "answers": {\n${Object.entries(answers).map((e) => line(e, '    ')).join(',\n')}\n  }\n}\n`;
          // The key never lands in a file.
          if (text.includes(key) || text.includes(key.slice(0, 8))) throw new Error('refusing to write: the recording contains the key');
          fs.writeFileSync(path.join(FIXTURES, `${area.file}.answers.json`), text);
        }
      }
      const r = await runEval(area.set, area.question, recorded);
      const bands = bandsFor(area.set.task ?? '');
      report.push({
        id: area.id,
        task: area.set.task,
        model: recorded.model ?? null,
        bands,
        n: area.set.cases.length,
        perBand: r.perBand,
        candidates: Object.fromEntries(CANDIDATES.map((t) => [t, actAt(r, t)])),
        wrong: r.cases.filter((c) => !c.correct).map((c) => ({ id: c.id, band: c.band, confidence: c.confidence, predicted: c.predicted, expected: c.expected })),
      });
    }
    fs.writeFileSync(process.env.JEV_REPORT ?? path.join(os.tmpdir(), 'jev-eval-report.json'), JSON.stringify({ mode: MODE, calls: totalCalls, areas: report }, null, 1));
  });
});
