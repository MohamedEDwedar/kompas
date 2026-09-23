import { useRouter } from 'expo-router';
import { useWindowDimensions, View } from 'react-native';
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
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  useScan(); // reads whether a real camera would mount and the current permission; never requests it (final review #9)

  const guideLeft = (width - GUIDE_W) / 2;
  const guideTop = height * 0.48 - GUIDE_H / 2;

  return (
    <View testID="screen-scan-camera" style={{ flex: 1, backgroundColor: color.camera }}>
      {/* Native use lands in Phase 4 (task-10-brief.md); web and demo always show the solid background.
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
        accessibilityLabel={t('sluiten', lang)}
        style={{ position: 'absolute', start: 12, top: 12, width: 48, height: 48, borderRadius: 24, backgroundColor: WHITE_15, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name="x" color={WHITE} />
      </Press>

      <Txt color={WHITE_90} textStyle={{ position: 'absolute', top: '12%', left: 0, right: 0, textAlign: 'center', fontSize: 14, lineHeight: 20 }}>
        {t('leg-de-bon-plat-alles-in-beeld', lang)}
      </Txt>

      <View style={{ position: 'absolute', left: guideLeft, top: guideTop, width: GUIDE_W, height: GUIDE_H, borderWidth: 2, borderColor: WHITE_70, borderRadius: 12 }}>
        <View style={{ position: 'absolute', left: -3, top: -3, width: 28, height: 28, borderTopWidth: 3, borderLeftWidth: 3, borderColor: color['hero-glow'], borderTopLeftRadius: 12 }} />
        <View style={{ position: 'absolute', right: -3, bottom: -3, width: 28, height: 28, borderBottomWidth: 3, borderRightWidth: 3, borderColor: color['hero-glow'], borderBottomRightRadius: 12 }} />
      </View>

      {/* bottom offsets carry insets.bottom so a taller nav bar (3-button nav runs ~48dp, wider
          than this row's fixed 36) never draws over the controls; zero on web. */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 130 + insets.bottom, alignItems: 'center' }}>
        <Press
          onPress={() => showToast(t('tweede-foto-toegevoegd', lang))}
          accessibilityRole="button"
          style={{ height: 34, paddingHorizontal: 14, borderRadius: 8, backgroundColor: WHITE_15, alignItems: 'center', justifyContent: 'center' }}
        >
          <Txt color={WHITE} textStyle={{ fontSize: 14, lineHeight: 20 }}>{t('nog-een-foto-lange-bon', lang)}</Txt>
        </Press>
      </View>

      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 36 + insets.bottom, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center' }}>
        <CamControl name="image" label={t('galerij', lang)} onPress={() => {}} />
        <Press
          onPress={() => { if (demo) router.push('/scan?state=processing'); }}
          accessibilityRole="button"
          accessibilityLabel={t('foto-maken', lang)}
          style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: WHITE, borderWidth: 6, borderColor: WHITE_35 }}
        />
        <CamControl name="zap" label={t('flits', lang)} onPress={() => {}} />
      </View>
    </View>
  );
}
