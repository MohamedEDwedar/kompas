import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, RadialGradient, Stop, Circle } from 'react-native-svg';
import { Txt } from './primitives/Txt';
import { KvRow } from './KvRow';
import { MoneyText } from './MoneyText';
import { useTheme, tint } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { color as palette } from '@theme';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

// prototype/parts/3-scan-plan.html:207-211 Screen/PlanWhatIf's `.hero[data-component=WhatIfResult]`:
// the same gradient+glow chrome as HeroNumber (prototype/parts/1-head.html:159-160), duplicated here
// rather than shared (task-3-brief.md ruling 7: only extract if it stays a clean small change — pulling
// it out of HeroNumber risks the already-passing Today hero screenshots for a ~15-line saving).
export function WhatIfResult({ periodCents, dayCents, saveCents }: { periodCents: number; dayCents: number; saveCents: number }) {
  const lang = useSession((s) => s.lang);
  const { color, radius, shadow } = useTheme();
  const white = palette.light['on-brand'];
  const keyColor = tint(white, 0.8);
  return (
    <LinearGradient
      colors={[color['hero-1'], color['hero-2']]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ marginTop: 12, paddingVertical: 20, paddingHorizontal: 22, borderRadius: radius.hero, overflow: 'hidden', ...boxShadow(shadow.hero) }}
    >
      <Svg width={220} height={220} style={{ position: 'absolute', top: -70, end: -60 }} pointerEvents="none">
        <Defs>
          <RadialGradient id="whatif-glow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={color['hero-glow']} stopOpacity={0.45} />
            <Stop offset="0.72" stopColor={color['hero-glow']} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={110} cy={110} r={110} fill="url(#whatif-glow)" />
      </Svg>
      <KvRow
        k={<Txt style="meta" color={keyColor}>{t('vrij-te-besteden-per-periode', lang)}</Txt>}
        v={<MoneyText cents={periodCents} whole color={periodCents < 0 ? color.over : white} />}
      />
      <KvRow k={<Txt style="meta" color={keyColor}>{t('per-dag', lang)}</Txt>} v={<MoneyText cents={dayCents} whole color={white} />} />
      <KvRow k={<Txt style="meta" color={keyColor}>{t('sparen-per-maand', lang)}</Txt>} v={<MoneyText cents={saveCents} whole color={white} />} />
    </LinearGradient>
  );
}
