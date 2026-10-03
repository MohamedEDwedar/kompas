// Calibrates the classifier's bands against TypeSafe Jev (Jev everywhere, Task 9; docs/classifier.md "Calibration").
// Usage:
//   KOMPAS_TYPESAFE_KEY=… npx tsx tools/jev-eval.ts [--area triage,wish,…] [--record]
//       asks Jev every labelled case of every area (tests/fixtures/jev/*.set.json) with the area's own question, the
//       way its call site asks (batched, or one request per mail / text / receipt); --record rewrites the areas'
//       *.answers.json with the answers (answers only; the key is read from the environment and never written)
//   npx tsx tools/jev-eval.ts --offline [--area …]
//       the same report on the recorded answers, no call
// Reports per area: n, accuracy per band (act / ask / ignore at the task's bands, config/classifier.json) and the act
// band's accuracy at the candidate thresholds 0.75 / 0.80 / 0.85 / 0.90. Re-run it after a Jev model update.
// The areas and their questions are src/integrations/classifier/eval/areas.ts; the run itself is the opt-in jest
// suite src/integrations/classifier/eval/__tests__/jev.live.test.ts (the app's modules load under jest only), with an
// in-memory database for llm_calls.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

interface BandResult { n: number; correct: number; accuracy: number | null }
interface AreaReport {
  id: string;
  task: string;
  model: string | null;
  bands: { act: number; ask: number };
  n: number;
  perBand: Record<'act' | 'ask' | 'ignore', BandResult>;
  candidates: Record<string, BandResult>;
  wrong: { id: string; band: string; confidence: number; predicted: unknown; expected: unknown }[];
}

const pct = (b: BandResult) => (b.accuracy == null ? '—' : `${Math.round(b.accuracy * 100)} %`);
const cell = (b: BandResult) => `${b.n} · ${pct(b)}`;

function main() {
  const offline = process.argv.includes('--offline');
  if (!offline && !process.env.KOMPAS_TYPESAFE_KEY) throw new Error('set KOMPAS_TYPESAFE_KEY (or use --offline)');
  const reportFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jev-eval-')), 'report.json');
  const env = {
    ...process.env,
    KOMPAS_JEV_EVAL: offline ? 'offline' : 'live',
    JEV_AREAS: arg('area') ?? '',
    JEV_RECORD: process.argv.includes('--record') ? '1' : '0',
    JEV_REPORT: reportFile,
  };
  const r = spawnSync('npx', ['jest', 'src/integrations/classifier/eval/__tests__/jev.live.test.ts', '--runInBand'], { env, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) throw new Error('the calibration run failed');
  const report = JSON.parse(fs.readFileSync(reportFile, 'utf8')) as { mode: string; calls: number; areas: AreaReport[] };
  console.log(`\n${report.mode === 'live' ? `live: ${report.calls} classifier calls` : 'offline: recorded answers'}\n`);
  console.log('| Area (task) | n | model | act | ask | ignore | act ≥ 0.75 | ≥ 0.80 | ≥ 0.85 | ≥ 0.90 |');
  console.log('|---|---|---|---|---|---|---|---|---|---|');
  for (const a of report.areas) {
    const c = (t: string) => cell(a.candidates[t]);
    console.log(`| ${a.id} (${a.task}, act ${a.bands.act.toFixed(2)}) | ${a.n} | ${a.model ?? '—'} | ${cell(a.perBand.act)} | ${cell(a.perBand.ask)} | ${cell(a.perBand.ignore)} | ${c('0.75')} | ${c('0.8')} | ${c('0.85')} | ${c('0.9')} |`);
  }
  if (process.argv.includes('--wrong')) {
    for (const a of report.areas) {
      for (const w of a.wrong) console.log(`${a.id} ${w.id}: ${String(w.predicted)} (${w.band}, ${w.confidence.toFixed(2)}) → expected ${String(w.expected)}`);
    }
  }
}

try {
  main();
} catch (e) {
  console.error(String(e));
  process.exit(1);
}
