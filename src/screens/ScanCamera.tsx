import { useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { cameraAccess } from '@/platform/registry';
import type { CameraHandle } from '@/platform/types';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { Icon } from '@/components/Icon';
import type { IconName } from '@/components/icons.gen';
import { useTheme, DIM_35 } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useScan } from '@/hooks/useScan';
import { t } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';
import { useScanFlow } from '@/state/scanFlow';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { pickFromGallery, preprocess, type CapturedImage } from '@/integrations/receipts/capture';

// One id per receipt; its second photo gets the same id with a `-2` suffix (receiptPath).
const receiptFileId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

// prototype/parts/1-head.html:382-391 (.camera/.guide/.hint/.ctrls/.shutter/.ctl): a fixed dark camera
// chrome, identical in both app themes already (theme/tokens.ts's `camera` token). These translucent
// white overlays are one-off values the prototype never tokenized either (baked straight into those
// CSS rules, not a `--color-*` custom property) — kept as local literals here rather than inventing
// new design tokens for a single screen. DIM_35 (the black dim) lives in '@/lib/theme' instead: Shell
// (AppProviders.tsx) composites it too, over its full-bleed strip above this screen.
const WHITE_90 = 'rgba(255,255,255,0.9)'; // eslint-disable-line design
const WHITE_70 = 'rgba(255,255,255,0.7)'; // eslint-disable-line design
const WHITE_35 = 'rgba(255,255,255,0.35)'; // eslint-disable-line design
const WHITE_15 = 'rgba(255,255,255,0.15)'; // eslint-disable-line design
const WHITE = '#fff'; // eslint-disable-line design

const GUIDE_W = 240;
const GUIDE_H = 400;

function CamControl({ name, label, onPress }: { name: IconName; label: string; onPress: () => void }) {
  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: WHITE_15, alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name={name} color={WHITE} />
    </Press>
  );
}

// Screen/ScanCamera (task-10-brief.md; Controller ruling #2 supersedes the original "real camera on
// native" step — see useScan.ts). None of this screen's absolute layout mirrors for Arabic: the
// prototype gives the close button alone `inset-inline-start` (this uses RN's logical `start`); the
// guide, its corner brackets, the dimming strips, the hint and the "another photo" chip are all plain
// physical `left`/`right` in the CSS, so they stay physical here too.
export function ScanCamera() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  // Demo: the prototype's toasts. On web outside demo there is no camera: the toast says so.
  const showToast = useActionToast();
  const toast = useOverlay((s) => s.showToast);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { mountCamera, granted } = useScan();
  const flow = useScanFlow();
  const { Camera } = cameraAccess();
  const cam = useRef<CameraHandle>(null);
  const fileId = useRef(receiptFileId());
  const [torch, setTorch] = useState(false);
  const shots = flow.phase === 'captured' ? flow.images.length : 0;

  // Phase 4 (Android, outside demo): a photo or a gallery image → resized JPEG under receipts/<year>/.
  async function save(src: { uri: string; width: number; height: number }): Promise<CapturedImage> {
    return preprocess(src.uri, { longestEdge: 1600, now: getClock()(), uuid: fileId.current, part: shots > 0 ? shots + 1 : undefined, width: src.width, height: src.height });
  }
  async function takePhoto(): Promise<CapturedImage | null> {
    if (!granted) { toast(t('no-camera-access-choose-a-photo-from-the-gallery', lang)); return null; }
    try {
      const pic = await cam.current?.takePicture();
      return pic ? await save(pic) : null;
    } catch (e) {
      log.error('scan.capture failed', String(e));
      toast(t('couldn-t-read-the-receipt-try-a-sharper-photo', lang));
      return null;
    }
  }
  function begin(img: CapturedImage) {
    fileId.current = receiptFileId();
    void flow.start([img]);
  }
  async function onShutter() {
    if (demo) return router.push('/scan?state=processing');
    if (!mountCamera) return showToast(t('take-photo', lang));
    const img = await takePhoto();
    if (img) begin(img);
  }
  async function onSecondPhoto() {
    if (demo || !mountCamera) return showToast(t('second-photo-added', lang));
    const img = await takePhoto();
    if (!img) return;
    flow.addImage(img);
    toast(t('second-photo-added', lang));
  }
  async function onGallery() {
    if (demo) return;
    if (!mountCamera) return showToast(t('gallery', lang));
    try {
      const picked = await pickFromGallery();
      if (picked) begin(await save(picked));
    } catch (e) {
      log.error('scan.gallery failed', String(e));
      toast(t('couldn-t-read-the-receipt-try-a-sharper-photo', lang));
    }
  }

  const guideLeft = (width - GUIDE_W) / 2;
  const guideTop = height * 0.48 - GUIDE_H / 2;

  return (
    <View testID="screen-scan-camera" style={{ flex: 1, backgroundColor: color.camera }}>
      {mountCamera && granted && <Camera ref={cam} style={StyleSheet.absoluteFill} torch={torch} />}
      {/* Android outside demo shows the live camera (Phase 4); web and demo always show the solid background.
          The strip above this screen — reserved by Shell (AppProviders.tsx) for the status bar on every
          other screen — is handled by Shell itself (task-12f): Shell keeps that padding (this screen's
          own layout, the Close button included, stays exactly where it always was) but recolours and
          dims the strip to match this screen's own camera+DIM_35 chrome and switches to a light
          status-bar style while `/scan` shows this state. A local fix here (painting past this View's
          own top edge) doesn't work on native — react-native-screens clips each tab's scene view to its
          own bounds, so nothing drawn in this screen can reach above where Shell's padding starts it. */}

      {/* Dimmed surroundings: four bars outside the guide rect — prototype/parts/1-head.html:383's
          box-shadow trick has no RN equivalent, so this draws the same 35% black overlay as plain Views. */}
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: guideTop, backgroundColor: DIM_35 }} />
      <View style={{ position: 'absolute', top: guideTop + GUIDE_H, left: 0, right: 0, bottom: 0, backgroundColor: DIM_35 }} />
      <View style={{ position: 'absolute', top: guideTop, left: 0, width: guideLeft, height: GUIDE_H, backgroundColor: DIM_35 }} />
      <View style={{ position: 'absolute', top: guideTop, right: 0, width: guideLeft, height: GUIDE_H, backgroundColor: DIM_35 }} />

      <Press
        onPress={() => router.back()}
        accessibilityRole="button"
        accessibilityLabel={t('close', lang)}
        style={{ position: 'absolute', start: 12, top: 12, width: 48, height: 48, borderRadius: 24, backgroundColor: WHITE_15, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name="x" color={WHITE} />
      </Press>

      <Txt color={WHITE_90} textStyle={{ position: 'absolute', top: '12%', left: 0, right: 0, textAlign: 'center', fontSize: 14, lineHeight: 20 }}>
        {t('lay-the-receipt-flat-all-of-it-in-view', lang)}
      </Txt>

      <View style={{ position: 'absolute', left: guideLeft, top: guideTop, width: GUIDE_W, height: GUIDE_H, borderWidth: 2, borderColor: WHITE_70, borderRadius: 12 }}>
        <View style={{ position: 'absolute', left: -3, top: -3, width: 28, height: 28, borderTopWidth: 3, borderLeftWidth: 3, borderColor: color['hero-glow'], borderTopLeftRadius: 12 }} />
        <View style={{ position: 'absolute', right: -3, bottom: -3, width: 28, height: 28, borderBottomWidth: 3, borderRightWidth: 3, borderColor: color['hero-glow'], borderBottomRightRadius: 12 }} />
      </View>

      {/* bottom offsets carry insets.bottom so a taller nav bar (3-button nav runs ~48dp, wider
          than this row's fixed 36) never draws over the controls; zero on web. */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 130 + insets.bottom, alignItems: 'center' }}>
        <Press
          onPress={() => { void onSecondPhoto(); }}
          accessibilityRole="button"
          style={{ height: 34, paddingHorizontal: 14, borderRadius: 8, backgroundColor: WHITE_15, alignItems: 'center', justifyContent: 'center' }}
        >
          <Txt color={WHITE} textStyle={{ fontSize: 14, lineHeight: 20 }}>{t('another-photo-long-receipt', lang)}</Txt>
        </Press>
      </View>

      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 36 + insets.bottom, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center' }}>
        <CamControl name="image" label={t('gallery', lang)} onPress={() => { void onGallery(); }} />
        <Press
          onPress={() => { void onShutter(); }}
          accessibilityRole="button"
          accessibilityLabel={t('take-photo', lang)}
          style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: WHITE, borderWidth: 6, borderColor: WHITE_35 }}
        />
        <CamControl name="zap" label={t('flash', lang)} onPress={() => { if (mountCamera) setTorch((on) => !on); }} />
      </View>
    </View>
  );
}
