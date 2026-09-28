import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { useTheme, statusColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

// prototype/parts/1-head.html:300-304 `.verdict`: paper bg tinted by status (fine/tight/over -bg), 14px
// radius, a 700/22px word and 15px lines, the last one ink-2 (runCheck() marks only the last <p> ink-2).
const WORD_ID: Record<'fits' | 'tight' | 'notNow', string> = { fits: 'fits', tight: 'tight', notNow: 'not-now-2' };
const WORD_STATUS: Record<'fits' | 'tight' | 'notNow', 'fine' | 'tight' | 'over'> = { fits: 'fine', tight: 'tight', notNow: 'over' };

export function Verdict({ word, lines }: { word: 'fits' | 'tight' | 'notNow'; lines: string[] }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { fg, bg } = statusColor(WORD_STATUS[word]);
  return (
    <View testID="verdict" accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ marginTop: 20, padding: 14, paddingHorizontal: 16, borderRadius: 14, backgroundColor: bg }}>
      <Txt style="title" color={fg} textStyle={{ fontSize: 26, lineHeight: 30, letterSpacing: 0 }}>{t(WORD_ID[word], lang)}</Txt>
      {lines.map((line, i) => (
        <Txt key={i} color={i === lines.length - 1 ? color['ink-2'] : color.ink} textStyle={{ fontSize: 15, marginTop: 4 }}>{line}</Txt>
      ))}
    </View>
  );
}
