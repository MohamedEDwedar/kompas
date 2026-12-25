import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { Icon } from '@/components/Icon';
import { EmptyState } from '@/components/EmptyState';
import { JoinAsk } from '@/components/JoinAsk';
import { ScreenHeader } from '@/components/ScreenHeader';
import { cameraAccess } from '@/platform/registry';
import { CamControl, WHITE, WHITE_15, WHITE_70, WHITE_90 } from '@/components/CameraChrome';
import { DIM_35, useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { usePairing } from '@/state/pairing';
import { useScan } from '@/hooks/useScan';
import { useSharing } from '@/hooks/useSharing';
import { pickShareFile, startJoin } from '@/hooks/pairingFlow';
import { goBack } from '@/navigation/goBack';
import { useQueryClient } from '@tanstack/react-query';
import { t, tr } from '@/i18n';

const GUIDE = 240;

interface Props { /** Whether the camera is on the screen: it takes the whole of it, without the tab bar. A stable function. */ onCamera?: (on: boolean) => void }
/** The join page: the scanner, or the question about an invite that was opened (the phone's own camera read the code, a file). */
export function SharingJoin({ onCamera }: Props) {
  const invite = usePairing((s) => s.invite);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  // Once it asks it stays the question: a Join on its way must not turn into a camera.
  const [asked, setAsked] = useState(false);
  if (invite && !asked) setAsked(true);
  return (demo ? state === 'ask' || state === 'member' : asked || !!invite) ? <Ask member={demo ? state === 'member' : undefined} /> : <Scanner onCamera={onCamera} />;
}

// prototype/parts/areas/settings-screens.html Screen/SharingJoin-Ask and -AskMember.
function Ask({ member }: { member?: boolean }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const showToast = useOverlay((s) => s.showToast);
  const { invite, forget } = usePairing();
  const { model } = useSharing();
  const busy = useRef(false);
  const inOne = demo ? !!member : model && !!model.household;
  const leave = () => { forget(); goBack(router, '/settings/household'); };

  async function onJoin() {
    if (demo) return router.replace('/settings/household/confirm');
    if (busy.current || !invite) return;
    busy.current = true;
    const fail = await startJoin(invite, lang);
    if (fail) { showToast(fail); return leave(); } // it lapsed, or is none: a new one has to be opened
    router.replace('/settings/household/confirm');
    forget();
  }

  return (
    <View testID={inOne == null ? undefined : inOne ? 'screen-sharing-join-ask-member' : 'screen-sharing-join-ask'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('household-2', lang), onPress: leave }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        {inOne === false && <JoinAsk onJoin={() => { void onJoin(); }} onCancel={leave} />}
        {inOne && (
          <EmptyState
            icon="users" text={t('you-are-already-in-a-household', lang)} paddingTop={72} note={t('to-join-another-one-leave-this-one-first', lang)}
            action={{ label: t('to-your-household', lang), onPress: () => { forget(); router.replace('/settings/household'); } }}
          />
        )}
      </ScrollView>
    </View>
  );
}

// prototype/parts/4d-shopping-sharing-screens.html Screen/SharingJoin (`no-tabs`): the camera reads the other phone's QR and
// hands it to the pairing; the invite file is the alternative, and that asks first. The prototype's "Simulate a scan" chip is part of the clickable
// prototype only and is not here. Without a camera (web, demo) the screen is the solid chrome, as the receipt scanner is.
function Scanner({ onCamera }: Props) {
  useEffect(() => {
    onCamera?.(true);
    return () => onCamera?.(false);
  }, [onCamera]);
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const showToast = useOverlay((s) => s.showToast);
  const openSheet = useOverlay((s) => s.openSheet);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const { mountCamera, granted } = useScan();
  const { Camera } = cameraAccess();
  const [torch, setTorch] = useState(false);
  const busy = useRef(false);

  async function onScan(data: string) {
    if (busy.current) return;
    busy.current = true;
    const fail = await startJoin(data, lang);
    if (!fail) return router.replace('/settings/household/confirm');
    showToast(fail);
    setTimeout(() => { busy.current = false; }, 1500); // a code that failed is not read again at once
  }

  const guideLeft = (width - GUIDE) / 2;
  const guideTop = height * 0.48 - GUIDE / 2;

  return (
    <View testID="screen-sharing-join" style={{ flex: 1, backgroundColor: color.camera }}>
      {mountCamera && granted && (
        <Camera style={StyleSheet.absoluteFill} torch={torch} onBarcode={(data) => { void onScan(data); }} />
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
        <CamControl name="file" label={t('invite-file', lang)} onPress={() => { if (demo) openSheet('share-import'); else void pickShareFile(router, lang, client); }} />
        <View />
        <CamControl name="zap" label={t('flash', lang)} onPress={() => { if (mountCamera) setTorch((on) => !on); }} />
      </View>
    </View>
  );
}
