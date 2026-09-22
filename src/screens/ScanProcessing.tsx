import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { ReceiptThumb } from '@/components/ReceiptThumb';
import { Steps, type StepItem } from '@/components/Steps';
import { Button } from '@/components/Button';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

// prototype/parts/3-scan-plan.html Screen/ScanProcessing + prototype/parts/4b-extra-screens.html
// Screen/ScanFailed (task-10-brief.md): the same header/thumb/steps shell, `failed` just swaps the
// steps' status and appends the error paragraph + retry row — no separate route file per the brief's
// file list (only ScanProcessing.tsx is listed), routed by app/(tabs)/scan/index.tsx on session.state.
export function ScanProcessing({ failed }: { failed?: boolean }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const setSession = useSession((s) => s.set);
  const { color, space } = useTheme();
  // Leaving this screen ends the processing/failed state; session.state only changes when the URL
  // carries ?state=, so a plain push would land back on this screen (final review #2).
  const leave = (href: '/scan' | '/scan/review/1') => { setSession({ state: null }); router.push(href); };

  const steps: StepItem[] = failed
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
      <ScreenHeader back={{ label: t('annuleren', lang), onPress: () => leave('/scan') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <ReceiptThumb failed={failed} />
        <Steps items={steps} />
        {failed && (
          <>
            <Txt color={color.over} textStyle={{ textAlign: 'center', marginTop: 32, marginBottom: 16 }}>
              {t('kon-de-bon-niet-lezen-probeer-een-scherpere-foto', lang)}
            </Txt>
            <View style={{ flexDirection: 'row', gap: 12, justifyContent: 'center' }}>
              <Button label={t('opnieuw', lang)} variant="secondary" autoWidth onPress={() => leave('/scan')} />
              <Button label={t('handmatig-invoeren', lang)} variant="secondary" autoWidth onPress={() => leave('/scan/review/1')} />
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
