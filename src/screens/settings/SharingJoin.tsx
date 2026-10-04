import { useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { CameraView } from 'expo-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { Icon } from '@/components/Icon';
import { CamControl, WHITE, WHITE_15, WHITE_70, WHITE_90 } from '@/components/CameraChrome';
import { DIM_35, useTheme } from '@/lib/theme';
import { getDb } from '@/data/db';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { usePairing } from '@/state/pairing';
import { useScan } from '@/hooks/useScan';
import { joinFromQr, QrExpired } from '@/sharing/household';
import { registry } from '@/sharing/carriers/registry';
import { t, tr } from '@/i18n';

const GUIDE = 240;

// prototype/parts/4d-shopping-sharing-screens.html Screen/SharingJoin (`no-tabs`): the camera reads the other phone's QR and
// hands it to the pairing; the invite file is the alternative. The prototype's "Simulate a scan" chip is part of the clickable
// prototype only and is not here. Without a camera (web, demo) the screen is the solid chrome, as the receipt scanner is.
// A join needs a carrier that can carry the pairing messages both ways: the share file cannot (it is sent by hand), so until
// the cloud carriers land (Tasks 14 and 15) a scan says so instead of starting a pairing that cannot finish.
export function SharingJoin() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const showToast = useOverlay((s) => s.showToast);
  const openSheet = useOverlay((s) => s.openSheet);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { mountCamera, granted } = useScan();
  const [torch, setTorch] = useState(false);
  const busy = useRef(false);

  async function onScan(data: string) {
    if (busy.current) return;
    busy.current = true;
    let joined = false;
    try {
      const carrier = registry.carriers().find((c) => !c.manual);
      if (!carrier) return void showToast(t('not-available-yet', lang));
      const r = await joinFromQr(getDb(), data, '', carrier, getClock()());
      usePairing.getState().set({ role: 'joiner', code: r.code });
      joined = true;
      router.replace('/settings/sharing/confirm');
    } catch (e) {
      if (e instanceof QrExpired) showToast(t('this-invite-expired', lang));
      else if (e instanceof Error && e.message === 'share: not a Kompas invite') showToast(tr("This isn't a Kompas invite.", lang));
      else { log.warn('share: join failed', { error: e instanceof Error ? e.name : 'error' }); showToast(t('no-connection-try-again', lang)); }
    } finally {
      if (!joined) setTimeout(() => { busy.current = false; }, 1500); // a code that failed is not read again at once
    }
  }

  const guideLeft = (width - GUIDE) / 2;
  const guideTop = height * 0.48 - GUIDE / 2;

  return (
    <View testID="screen-sharing-join" style={{ flex: 1, backgroundColor: color.camera }}>
      {mountCamera && granted && (
        <CameraView
          style={StyleSheet.absoluteFill} facing="back" enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => { void onScan(data); }}
        />
      )}
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: guideTop, backgroundColor: DIM_35 }} />
      <View style={{ position: 'absolute', top: guideTop + GUIDE, left: 0, right: 0, bottom: 0, backgroundColor: DIM_35 }} />
      <View style={{ position: 'absolute', top: guideTop, left: 0, width: guideLeft, height: GUIDE, backgroundColor: DIM_35 }} />
      <View style={{ position: 'absolute', top: guideTop, right: 0, width: guideLeft, height: GUIDE, backgroundColor: DIM_35 }} />

      <Press
        onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('close', lang)}
        style={{ position: 'absolute', start: 12, top: 12, width: 48, height: 48, borderRadius: 24, backgroundColor: WHITE_15, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name="x" color={WHITE} />
      </Press>

      <Txt color={WHITE_90} textStyle={{ position: 'absolute', top: '12%', left: 0, right: 0, textAlign: 'center', fontSize: 14, lineHeight: 20 }}>
        {t('scan-the-code-on-the-other-person-s-phone', lang)}
      </Txt>

      <View style={{ position: 'absolute', left: guideLeft, top: guideTop, width: GUIDE, height: GUIDE, borderWidth: 2, borderColor: WHITE_70, borderRadius: 12 }}>
        <View style={{ position: 'absolute', left: -3, top: -3, width: 28, height: 28, borderTopWidth: 3, borderLeftWidth: 3, borderColor: color['hero-glow'], borderTopLeftRadius: 12 }} />
        <View style={{ position: 'absolute', right: -3, bottom: -3, width: 28, height: 28, borderBottomWidth: 3, borderRightWidth: 3, borderColor: color['hero-glow'], borderBottomRightRadius: 12 }} />
      </View>
      {mountCamera && !granted && (
        <Txt color={WHITE_90} textStyle={{ position: 'absolute', top: guideTop + GUIDE + 16, left: 24, right: 24, textAlign: 'center', fontSize: 14, lineHeight: 20 }}>
          {tr('Camera access is off. Allow it in Settings to scan.', lang)}
        </Txt>
      )}

      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 36 + insets.bottom, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center' }}>
        <CamControl name="file" label={t('invite-file', lang)} onPress={() => { if (demo) openSheet('share-import'); else showToast(t('not-available-yet', lang)); }} />
        <View />
        <CamControl name="zap" label={t('flash', lang)} onPress={() => { if (mountCamera) setTorch((on) => !on); }} />
      </View>
    </View>
  );
}
