import { useState } from 'react';
import { View } from 'react-native';
import { AmountInput, textToCents } from './AmountInput';
import { TextField, FieldShell } from './primitives/Field';
import { LtrText } from './primitives/LtrText';
import { Txt } from './primitives/Txt';
import { Segmented } from './Segmented';
import { useTheme } from '@/lib/theme';
import { sourceCents } from '@/lib/money';
import { localizeText, t, trStored } from '@/i18n';
import { atMost } from '@/i18n/compose';
import { useSession } from '@/state/session';

/** A percentage to a millionth: up to € 10.000 a part that was typed in euro comes back to exactly that cent (P-16). */
const exact = (pct: number) => Math.round(pct * 1e6) / 1e6;
const asText = (pct: number) => String(Math.round(pct * 100) / 100).replace('.', ',');
/** The parts can be worked out: a number, and no more than the whole amount. */
export const partFits = (pct: number | null): pct is number => pct != null && pct >= 0 && pct <= 100;

/**
 * prototype/parts/areas/plan-sheets.html PartnerPart (Sheet/ShareSplit-Custom, Sheet/ShareDefault): with one partner a custom split is one field, their part, in percent or in euro; yours is
 * the rest, so it always adds up. It is kept as a percentage. `amountCents` null (a default is of no amount): percent only. `onChange` gets the percentage, null for no number.
 */
export function PartnerPart({ name, amountCents, percent, inEuro, onChange }: { name: string; amountCents: number | null; percent: number | null; inEuro?: boolean; onChange: (percent: number | null) => void }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const [euro, setEuro] = useState(!!inEuro);
  const [text, setText] = useState(percent == null ? '' : localizeText(asText(percent), lang)); // the default sheet's own field
  const asPercent = (hundredths: number | null) => onChange(hundredths == null ? null : hundredths / 100);
  if (amountCents == null) {
    return <TextField label={name} value={text} keyboardType="decimal-pad" ltr trailing={<LtrText color={color['ink-2']}>%</LtrText>} onChangeText={(v) => { setText(v); asPercent(textToCents(v, lang)); }} />;
  }
  return (
    <FieldShell label={name}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          {euro
            ? <AmountInput key="euro" label={name} testID="partner-part" valueCents={percent == null ? null : Math.round((amountCents * percent) / 100)} onChange={(c) => onChange(c == null ? null : exact((100 * c) / amountCents))} />
            : <AmountInput key="percent" unit="%" label={name} testID="partner-part" valueCents={null} initialText={percent == null ? '' : localizeText(asText(percent), lang)} onChange={asPercent} />}
        </View>
        <View style={{ width: 112 }}><Segmented options={['%', '€']} value={euro ? 1 : 0} onChange={(i) => setEuro(i === 1)} /></View>
      </View>
      {percent != null && percent > 100 && <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{atMost(sourceCents(amountCents), lang)}</Txt>}
    </FieldShell>
  );
}

/** The percentages of a custom split: with one partner theirs and the rest, else what was typed for each member. */
export function percentsOf(me: string, partnerId: string | null, theirs: number | null, ids: readonly string[], texts: Readonly<Record<string, string>>): Record<string, number> {
  if (partnerId) return { [me]: exact(100 - (theirs ?? 0)), [partnerId]: exact(theirs ?? 0) };
  return Object.fromEntries(ids.map((id) => [id, Number((texts[id] ?? '').replace(',', '.')) || 0]));
}

/** With three or more members: one percent field each, and the running total, which has to be 100. */
export function MemberPercents({ me, members, texts, percents, valid, onChange }: { me: string; members: readonly { id: string; name: string }[]; texts: Readonly<Record<string, string>>; percents: Readonly<Record<string, number>>; valid: boolean; onChange: (id: string, text: string) => void }) {
  const lang = useSession((s) => s.lang);
  const { color, radius } = useTheme();
  return (
    <>
      {members.map((m) => (
        <TextField key={m.id} label={m.id === me ? t('your-share', lang) : trStored(m.name, lang)} value={texts[m.id] ?? ''} onChangeText={(v) => onChange(m.id, v)} keyboardType="decimal-pad" placeholder="%" />
      ))}
      <View style={{ marginTop: 16, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: color.paper, borderRadius: radius.card }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
          <Txt style="meta" color={color['ink-2']}>{t('total', lang)}</Txt>
          <LtrText style="amount">{localizeText(`${Math.round(Object.values(percents).reduce((a, b) => a + b, 0) * 100) / 100} %`, lang)}</LtrText>
        </View>
        {!valid && <Txt style="meta" color={color['ink-2']}>{t('the-percentages-must-add-up-to-100', lang)}</Txt>}
      </View>
    </>
  );
}
