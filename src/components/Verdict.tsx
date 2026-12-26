import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { AffordView } from '@/engine/afford';
import type { AffordLine } from '@/hooks/affordLines';
import { t } from '@/i18n';
import { bringInStatement, connectAgainFirst, seesAccountUpTo, updateFirst } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { statusColor, useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { Txt } from './primitives/Txt';

// prototype/parts/1-head.html `.verdict`: a card in the colour of the answer (paper without one), a 26px word and 15px lines. How the answer was worked out is quiet.
// Dutch writes "€ 84": the two stay on one line.
const WORD = { yes: ['yes-you-can', 'fine'], notYet: ['not-yet-3', 'tight'], no: ['no-not-now', 'over'] } as const;

function Card({ bg, children, testID }: { bg: string; children: ReactNode; testID?: string }) {
  return <View testID={testID} accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ marginTop: 20, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 14, backgroundColor: bg }}>{children}</View>;
}

/** "Can I afford it?": yes, not yet or no, with its sentences (hooks/affordLines.ts). */
export function Verdict({ word, lines }: { word: keyof typeof WORD; lines: readonly AffordLine[] }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const [id, status] = WORD[word], { fg, bg } = statusColor(status);
  return (
    <Card testID="verdict" bg={bg}>
      <Txt style="title" color={fg} textStyle={{ fontSize: 26, lineHeight: 30, letterSpacing: 0 }}>{t(id, lang)}</Txt>
      {lines.map((line) => <Txt key={line.text} color={line.quiet ? color['ink-2'] : color.ink} textStyle={{ fontSize: 15, marginTop: 4 }}>{line.text.replaceAll('€ ', '€\u00a0')}</Txt>)}
    </Card>
  );
}

/** No answer yet: what is needed first, and why (UI spec 5.12, "No answer"). */
export function AffordNeed({ view }: { view: Exclude<AffordView, { ready: true }> }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  if (view.missing !== 'balance') return <Txt textStyle={{ marginTop: 12, marginBottom: 16 }}>{t(view.missing === 'income' ? 'add-your-income-and-payday-first-then-kompas-can' : 'choose-a-date-within-a-year', lang)}</Txt>;
  const first = { none: bringInStatement, live: updateFirst, ended: connectAgainFirst }[view.bank];
  return (
    <Card bg={color.paper}>
      <Txt style="section">{first(view.account, lang)}</Txt>
      <Txt textStyle={{ fontSize: 15, marginTop: 4 }}>{seesAccountUpTo(formatDay(view.balanceAsOf, 'en'), lang)}</Txt>
    </Card>
  );
}
