import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { ReceiptThumb } from '@/components/ReceiptThumb';
import { Steps, type StepItem } from '@/components/Steps';
import { Button } from '@/components/Button';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t } from '@/i18n';
import { useScanFlow } from '@/state/scanFlow';
import { useManualReceipt } from '@/hooks/useReceiptWrites';
import { useOverlay } from '@/state/overlay';
import { getClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { log } from '@/lib/log';
import type { ScanStep } from '@/services/receipts/ReceiptPipeline';

const ORDER: ScanStep[] = ['reading', 'classifying', 'linking'];
const LABEL: Record<ScanStep, string> = { reading: 'bon-lezen', classifying: 'artikelen-indelen-2', linking: 'koppelen-aan-transactie' };

// prototype/parts/3-scan-plan.html Screen/ScanProcessing + prototype/parts/4b-extra-screens.html
// Screen/ScanFailed (task-10-brief.md): the same header/thumb/steps shell, `failed` just swaps the
// steps' status and appends the error paragraph + retry row — no separate route file per the brief's
// file list (only ScanProcessing.tsx is listed), routed by app/(tabs)/scan/index.tsx on session.state.
// `live` (Phase 4, outside demo): the frame follows state/scanFlow.ts — the current step, the failure and its
// reason, and on success the review screen of the new receipt.
export function ScanProcessing({ failed: failedProp, live }: { failed?: boolean; live?: boolean }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const setSession = useSession((s) => s.set);
  const { color, space } = useTheme();
  const flow = useScanFlow();
  const client = useQueryClient();
  const manual = useManualReceipt();
  const { showToast } = useOverlay();
  const failed = live ? flow.phase === 'failed' : failedProp;
  // Leaving this screen ends the processing/failed state; session.state only changes when the URL
  // carries ?state=, so a plain push would land back on this screen (final review #2).
  const leave = (href: '/scan' | '/scan/review/1') => { setSession({ state: null }); router.push(href); };

  const reviewId = live && flow.phase === 'review' ? flow.receiptId : null;
  useEffect(() => {
    if (reviewId == null) return;
    void client.invalidateQueries();
    flow.reset();
    router.replace(`/scan/review/${reviewId}`);
  }, [reviewId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function enterByHand() {
    const images = flow.phase === 'failed' ? flow.images : [];
    try {
      const id = await manual.mutateAsync({ imagePath: images[0]?.uri ?? null, purchasedAt: amsterdamDay(getClock()()) });
      flow.reset();
      router.replace(`/scan/review/${id}`);
    } catch (e) {
      log.error('scan.manual failed', String(e));
      showToast(t('opslaan-mislukt-probeer-het-opnieuw', lang));
    }
  }

  const liveStep = flow.phase === 'processing' || flow.phase === 'failed' ? flow.step : 'reading';
  const steps: StepItem[] = live
    ? ORDER.map((step, i) => ({ label: t(LABEL[step], lang), status: flow.phase === 'review' || i < ORDER.indexOf(liveStep) ? 'done' : i > ORDER.indexOf(liveStep) ? 'pending' : failed ? 'failed' : 'current' }))
    : failed
    ? [
        { label: t('bon-lezen', lang), status: 'done' },
        { label: t('artikelen-indelen-2', lang), status: 'failed' },
        { label: t('koppelen-aan-transactie', lang), status: 'pending' },
      ]
    : [
        { label: t('bon-lezen', lang), status: 'current' },
        { label: t('artikelen-indelen-2', lang), status: 'pending' },
        { label: t('koppelen-aan-transactie', lang), status: 'pending' },
      ];

  return (
    <View testID={failed ? 'screen-scan-failed' : 'screen-scan-processing'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('annuleren', lang), onPress: live ? flow.reset : () => leave('/scan') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <ReceiptThumb failed={failed} />
        <Steps items={steps} />
        {failed && (
          <>
            <Txt color={color.over} textStyle={{ textAlign: 'center', marginTop: 32, marginBottom: 16 }}>
              {t(live && flow.phase === 'failed' ? flow.reason : 'kon-de-bon-niet-lezen-probeer-een-scherpere-foto', lang)}
            </Txt>
            <View style={{ flexDirection: 'row', gap: 12, justifyContent: 'center' }}>
              <Button label={t('opnieuw', lang)} variant="secondary" autoWidth onPress={live ? flow.reset : () => leave('/scan')} />
              <Button label={t('handmatig-invoeren', lang)} variant="secondary" autoWidth onPress={live ? () => { void enterByHand(); } : () => leave('/scan/review/1')} />
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
