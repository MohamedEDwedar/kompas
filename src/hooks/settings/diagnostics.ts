import { t } from '@/i18n';
import { type Lang } from '@/state/session';

// ---------------------------------------------------------------------------------------------
// Diagnostics (prototype/parts/4-insights-settings.html:286-302, Screen/SettingsDiagnostics)
// ---------------------------------------------------------------------------------------------
// Demo rows only; src/hooks/useDiagnostics.ts serves a real database from `sync_runs` (closeout #57).
// `aiCalls`: the AI calls this month (Phase 1 Task 11), real data only — the demo state has none.
// aiPerTask / lastSync (deferred items 2 and 4): real data only, hidden in the prototype's demo frame.
export interface DiagnosticsModel { requestsToday: string; aiCalls?: string; aiPerTask?: string; lastSync?: string; runs: { job: string; sub: string; status: 'ok' | 'error' }[] }
export function diagnosticsModel(lang: Lang): DiagnosticsModel {
  return {
    requestsToday: t('bank-requests-today-2-of-4', lang),
    runs: [
      { job: t('bank', lang), sub: t('14-02-3-new-0-duplicates', lang), status: 'ok' },
      { job: 'Lidl Plus', sub: t('13-58-1-receipt', lang), status: 'ok' },
      { job: 'Albert Heijn', sub: t('13-58-0-receipts', lang), status: 'ok' },
      { job: t('bank', lang), sub: t('08-00-timed-out-after-30-s', lang), status: 'error' },
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// Log viewer (prototype/parts/4c-extra-screens.html:228-246, Screen/SettingsLog) — always LTR, never
// translated (d3-rulings / plan's Global Constraints: "log lines are LtrText").
// ---------------------------------------------------------------------------------------------
export type LogFilter = 'all' | 'errors' | 'bank' | 'receipts' | 'ai';
type LogCategory = 'bank' | 'receipts' | 'ai' | 'mail' | 'alerts' | 'scheduler';
const LOG_LINES: { text: string; error: boolean; category: LogCategory }[] = [
  { text: '14:02:11 bank.sync abnamro ok inserted=3 skipped=41 359ms', error: false, category: 'bank' },
  { text: '14:02:10 bank.sync abnamro balance=•••• accounts=2', error: false, category: 'bank' },
  { text: '13:58:40 receipts.lidl ok new=1 380ms', error: false, category: 'receipts' },
  { text: '13:58:39 receipts.ah ok new=0 512ms', error: false, category: 'receipts' },
  { text: '13:58:20 mail.sync gmail headers=18 parsed=4 skipped=14', error: false, category: 'mail' },
  { text: '13:58:22 ai.extract deepseek tokens=1.2k 2.1s conf=0.91', error: false, category: 'ai' },
  { text: '13:40:02 alerts.eval fired=recurring_candidate(Disney+)', error: false, category: 'alerts' },
  { text: '08:00:31 bank.sync abnamro ERROR timeout after 30s', error: true, category: 'bank' },
  { text: '08:00:00 scheduler tick jobs=4', error: false, category: 'scheduler' },
];

// prototype's filter chips (Alles/Fouten/Bank/Bonnen/AI, line 232) carry no onclick handler — the
// filtering behaviour itself is this task's own interface (useLogLines(filter)), not ported from the
// prototype; 'mail'/'alerts'/'scheduler' lines have no matching chip, so they show only under 'all'.
// Demo lines only; src/hooks/useDiagnostics.ts reads the real log outside demo (closeout #57).
export function logLines(filter: LogFilter): { text: string; error: boolean }[] {
  const rows = filter === 'all' ? LOG_LINES : filter === 'errors' ? LOG_LINES.filter((l) => l.error) : LOG_LINES.filter((l) => l.category === filter);
  return rows.map(({ text, error }) => ({ text, error }));
}
