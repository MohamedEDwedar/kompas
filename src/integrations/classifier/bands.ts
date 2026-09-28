import { classifierConfig, type BandThresholds } from './config';

// The confidence bands (config/classifier.json `bands`): at or above `act` the answer is acted on, from `ask` it is
// used with a check (the owner confirms, or the row is marked for review), below it is ignored. A task may override
// either threshold in `bands.tasks.<task>` (toneGuard blocks from 0.50). Every call site bands through here: no
// threshold is written anywhere else.

export type Band = 'act' | 'ask' | 'ignore';

/** The thresholds for `task` (its llm_calls task name): the defaults with the task's overrides on top. */
export function bandsFor(task: string): BandThresholds {
  const { act, ask, tasks } = classifierConfig().bands;
  const b = { act, ask, ...tasks?.[task] };
  if (!(b.ask >= 0 && b.ask <= b.act && b.act <= 1)) throw new Error(`classifier bands for ${task}: need 0 ≤ ask ≤ act ≤ 1`);
  return b;
}

/** act ≥ act, ask ≥ ask, ignore below. For a yes/no answer, band its `yes` value (a high yes is what code acts on). */
export function band(task: string, confidence: number, bands: BandThresholds = bandsFor(task)): Band {
  return confidence >= bands.act ? 'act' : confidence >= bands.ask ? 'ask' : 'ignore';
}
