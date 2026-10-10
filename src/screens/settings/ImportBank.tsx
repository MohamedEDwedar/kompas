import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { SyncStatus } from '@/components/SyncStatus';
import { Button } from '@/components/Button';
import { Banner } from '@/components/Banner';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { HowToSteps } from '@/components/HowToSteps';
import { useTheme, categoryColor } from '@/lib/theme';
import { formatDay } from '@/lib/dates';
import { useSession, type Lang } from '@/state/session';
import { t, tr } from '@/i18n';
import { categorisedSummary, importNewCounts, moneyInOut, readingFile, transactionCount } from '@/i18n/compose';
import { useImport } from '@/hooks/useImport';
import { IMPORT_BANKS, IMPORT_SEND, isImportBank } from '@/integrations/import/banks';
import { bankOfIban } from '@/integrations/banks/registry';
import type { ImportErrorCode, ImportProgress, ImportSummary } from '@/services/import/importStatements';

// The demo's import (prototype runImport()): two files read, then the summary state (Screen/SettingsImportBank-Done).
const STEP_MS = 600;
const DEMO_SUMMARY: ImportSummary = {
  files: [{ name: 'MT940.STA', error: null, rows: 517 }, { name: 'Rekeningoverzicht.pdf', error: 'unknown-format', rows: 0 }],
  accounts: [
    { iban: 'NL00ABNA0000001234', from: '2026-06-01', to: '2026-09-30', rows: 508, inCents: 1248000, outCents: 1123635 },
    { iban: 'NL00ABNA0000005678', from: '2026-06-03', to: '2026-09-28', rows: 9, inCents: 0, outCents: 0 },
  ],
  newCount: 421,
  dupCount: 96,
};
const DEMO_ERROR: ImportProgress = { stage: 'error', code: 'unknown-format', summary: { files: [{ name: 'Rekeningoverzicht.pdf', error: 'unknown-format', rows: 0 }], accounts: [], newCount: 0, dupCount: 0 } };
const DEMO_DONE: ImportProgress = { stage: 'done', summary: DEMO_SUMMARY, categorised: 421, toReview: 23, fixedFound: 8, skippedLlm: null };

const ERROR_TEXT: Record<ImportErrorCode, string> = { 'unknown-format': 'not-a-bank-statement', read: 'could-not-be-read', malformed: 'damaged-or-incomplete-file' };
// Under 3 months of history the income and fixed-cost detection has too little to go on (the import screen's advice).
const SHORT_DAYS = 84;

// prototype/parts/4-insights-settings.html Screen/SettingsImportBank: the bank's download steps and the file picker;
// after an import, its summary (Screen/SettingsImportBank-Done).
export function ImportBank() {
  const router = useRouter();
  const { bank } = useLocalSearchParams<{ bank: string }>();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const { color, space } = useTheme();
  const real = useImport();
  const [demoStep, setDemoStep] = useState<ImportProgress | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const runDemo = useCallback(() => {
    timers.current.forEach(clearTimeout);
    setDemoStep({ stage: 'reading', file: 1, files: 2 });
    timers.current = [
      setTimeout(() => setDemoStep({ stage: 'reading', file: 2, files: 2 }), STEP_MS),
      setTimeout(() => setDemoStep({ stage: 'categorising', summary: DEMO_SUMMARY }), STEP_MS * 2),
      setTimeout(() => setDemoStep(DEMO_DONE), STEP_MS * 4),
    ];
  }, []);

  if (!bank || !isImportBank(bank)) return <Redirect href="/settings/sources/import" />;
  const info = IMPORT_BANKS[bank];
  const title = bank === 'other' ? t('other-bank', lang) : info.name;
  const progress = demo ? (state === 'done' ? DEMO_DONE : state === 'error' ? DEMO_ERROR : demoStep) : real.progress;
  // An error is not a summary: the steps and the button stay so the owner can try again (U4).
  const finished = progress?.stage === 'done' || progress?.stage === 'categorising';
  const choose = demo ? runDemo : () => { void real.pick(); };

  return (
    // the demo's summary is its own prototype frame (Screen/SettingsImportBank-Done, routes.json settings-import-done)
    <View testID={demo && state === 'done' ? 'screen-settings-import-done' : demo && state === 'error' ? 'screen-settings-import-error' : 'screen-settings-import-bank'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('statement-import', lang), onPress: () => goBack(router, '/settings/sources/import') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{title}</Txt>
        {finished ? (
          <Summary progress={progress} lang={lang} onToday={() => router.push('/')} onMore={choose} />
        ) : (
          <>
            {progress?.stage === 'error' && (
              <>
                <Banner tone="over" title={t('nothing-was-imported', lang)} sub={t(ERROR_TEXT[progress.code], lang)} actions={[]} />
                <SkippedFiles files={progress.summary.files} lang={lang} />
              </>
            )}
            <SectionHeader title={t('how-to-download', lang)} />
            <HowToSteps steps={[...info.steps, IMPORT_SEND].map((s) => tr(s, lang))} />
            <Txt style="meta" color={color['ink-3']} textStyle={{ marginTop: 12 }}>{t('menu-names-can-differ-a-little-per-version-of-yo', lang)}</Txt>
            <Button label={t('choose-files', lang)} variant="primary" style={{ marginTop: 24 }} disabled={progress?.stage === 'reading'} onPress={choose} />
            <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('you-can-pick-several-files-at-once-files-you-imp', lang)}</Txt>
            {progress?.stage === 'reading' && (
              <View style={{ marginTop: 24 }}>
                <SyncStatus state="syncing" text={readingFile(progress.file, progress.files, lang)} />
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

// The files that were skipped and why (the summary's, and the error state's).
function SkippedFiles({ files, lang }: { files: ImportSummary['files']; lang: Lang }) {
  const skipped = files.filter((f) => f.error);
  if (!skipped.length) return null;
  return (
    <>
      <SectionHeader title={t('skipped-files', lang)} />
      <List card>
        {skipped.map((f, i) => (
          <ListRow key={`${f.name}:${i}`} two title={f.name} titleLtr sub={t(ERROR_TEXT[f.error!], lang)} tile={{ icon: 'file', color: categoryColor(CATEGORY_KEY.other) }} />
        ))}
      </List>
    </>
  );
}

function accountName(iban: string): string {
  return `${bankOfIban(iban) ?? ''} •••• ${iban.slice(-4)}`.trim();
}

// Screen/SettingsImportBank-Done: new and known rows, per account its period and rows, the money in and out, the files
// that were skipped and why, a warning under 3 months, then the categorising result and the way to Today.
function Summary({ progress, lang, onToday, onMore }: { progress: ImportProgress; lang: Lang; onToday: () => void; onMore: () => void }) {
  const { color } = useTheme();
  if (progress.stage === 'reading' || progress.stage === 'error') return null;
  const { summary } = progress;
  const from = summary.accounts.map((a) => a.from).sort()[0];
  const to = summary.accounts.map((a) => a.to).sort().at(-1);
  const short = from && to && (Date.parse(to) - Date.parse(from)) / 86_400_000 < SHORT_DAYS;
  const money = summary.accounts.reduce((m, a) => ({ in: m.in + a.inCents, out: m.out + a.outCents }), { in: 0, out: 0 });
  const period = (a: ImportSummary['accounts'][number]) => `${formatDay(a.from, lang, { year: a.from.slice(0, 4) !== a.to.slice(0, 4) })} – ${formatDay(a.to, lang, { year: true })} · ${transactionCount(a.rows, lang)}`;
  return (
    <>
      {summary.accounts.length > 0 && <Txt textStyle={{ marginTop: 12 }}>{importNewCounts(summary.newCount, summary.dupCount, lang)}</Txt>}
      {short && <Banner tone="tight" title={t('less-than-3-months-imported', lang)} sub={t('income-and-fixed-costs-may-be-missed-import-an-o', lang)} actions={[]} />}
      {summary.accounts.length > 0 && (
        <>
          <SectionHeader title={t('accounts', lang)} />
          <List card>
            {summary.accounts.map((a) => (
              <ListRow key={a.iban} two title={accountName(a.iban)} titleLtr sub={period(a)} tile={{ icon: 'bank', color: color.brand }} />
            ))}
          </List>
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{moneyInOut(money.in, money.out, lang)}</Txt>
        </>
      )}
      <SkippedFiles files={summary.files} lang={lang} />
      {progress.stage === 'categorising' && (
        <View style={{ marginTop: 16 }}>
          <SyncStatus state="syncing" text={t('assigning-categories', lang)} />
        </View>
      )}
      {progress.stage === 'done' && (
        <>
          <Txt style="meta" color={color.fine} textStyle={{ marginTop: 16 }}>{categorisedSummary(progress.toReview, progress.fixedFound, lang)}</Txt>
          <Button label={t('to-today', lang)} variant="primary" style={{ marginTop: 24 }} onPress={onToday} />
          <Button label={t('choose-more-files', lang)} variant="text" style={{ marginTop: 8, alignSelf: 'stretch', width: '100%' }} onPress={onMore} />
        </>
      )}
    </>
  );
}
