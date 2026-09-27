import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { SyncStatus } from '@/components/SyncStatus';
import { Button } from '@/components/Button';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t } from '@/i18n';
import { useImport } from '@/hooks/useImport';
import type { ImportProgress } from '@/services/import/importCamt';
import { importCounts } from '@/i18n/compose';

type ImportStep = 'idle' | 'reading' | 'assigning' | 'done';
const STEP_MS = 700; // controller ruling: normalised step timing, not the prototype's own 900/2200ms

// prototype/parts/7-js.html runImport(): a two-step demo import (read the file, then assign categories)
// that replaces `#import-result`'s content on a timer. Colocated with the screen (not its own hooks/
// file) — task-6-brief.md's Files list creates only Import.tsx for this screen.
function useImportDemo() {
  const [step, setStep] = useState<ImportStep>('idle');
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const start = useCallback(() => {
    timers.current.forEach(clearTimeout);
    setStep('reading');
    timers.current = [
      setTimeout(() => setStep('assigning'), STEP_MS),
      setTimeout(() => setStep('done'), STEP_MS * 2),
    ];
  }, []);
  return { step, start };
}

export function Import() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const { step, start } = useImportDemo();
  // Outside demo the button runs the real import (Phase 1): the same three states, with the real counts.
  const real = useImport();

  return (
    <View testID="screen-settings-import" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('instellingen', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('importeren', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>
          {t('download-een-camt-053-bestand-in-de-abn-amro-app', lang)}
        </Txt>
        <Button label={t('kies-camt-bestand', lang)} variant="primary" style={{ marginTop: 24 }} onPress={demo ? start : () => { void real.pick(); }} />

        <View style={{ marginTop: 24 }}>
          {demo ? (
            <>
              {step === 'reading' && <SyncStatus state="syncing" text={t('bestand-lezen', lang)} />}
              {(step === 'assigning' || step === 'done') && (
                <ImportResult counts={t('1-842-nieuw-0-dubbel-2-rekeningen', lang)} assigning={step === 'assigning'} done={step === 'done' ? t('categorie-n-toegewezen-14-vaste-lasten-gevonden', lang) : null} onToday={() => router.push('/')} />
              )}
            </>
          ) : (
            <RealImport progress={real.progress} onToday={() => router.push('/')} />
          )}
        </View>
      </ScrollView>
    </View>
  );
}

// The prototype's result block (7-js.html runImport()): the counts, then the assigning spinner or the fine
// "Categorieën toegewezen" line with the button to Today.
function ImportResult({ counts, assigning, done, onToday }: { counts: string; assigning: boolean; done: string | null; onToday: () => void }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  return (
    <>
      <Txt>{counts}</Txt>
      {assigning && (
        <View style={{ marginTop: 8 }}>
          <SyncStatus state="syncing" text={t('categorie-n-toewijzen', lang)} />
        </View>
      )}
      {done && (
        <>
          <Txt style="meta" color={color.fine} textStyle={{ marginTop: 8 }}>{done}</Txt>
          <Button label={t('naar-vandaag', lang)} variant="primary" style={{ marginTop: 24 }} onPress={onToday} />
        </>
      )}
    </>
  );
}

function RealImport({ progress, onToday }: { progress: ImportProgress | null; onToday: () => void }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  if (!progress) return null;
  if (progress.stage === 'reading') return <SyncStatus state="syncing" text={t('bestand-lezen', lang)} />;
  if (progress.stage === 'error') {
    return <Txt style="meta" color={color.over}>{t(progress.code === 'not-camt053' ? 'dit-bestand-is-geen-camt-053-afschrift' : 'kon-het-bestand-niet-lezen', lang)}</Txt>;
  }
  const counts = importCounts(progress.newCount, progress.dupCount, progress.accounts, lang);
  return <ImportResult counts={counts} assigning={progress.stage === 'categorising'} done={progress.stage === 'done' ? t('categorie-n-toegewezen', lang) : null} onToday={onToday} />;
}
