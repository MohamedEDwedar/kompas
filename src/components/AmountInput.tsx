import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { LtrText } from './primitives/LtrText';
import { useFocusRing } from './primitives/focusRing';
import { useTheme, fontFamily } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { parseAmount } from '@/lib/parseAmount';
import { t, localizeText } from '@/i18n';

// prototype/parts/1-head.html:277-280 `.amount-input`: 64px row, paper bg, rule border, a 500/28px
// ink-3 euro sign and 600/28px tabular digits. A seeded value keeps the prototype's input notation (a decimal comma,
// "3300,00") in every language, as the prototype's amount inputs do; only the placeholder follows the language's
// notation. What the owner types is read in any convention — "12.50" or "12,50", thousands grouped either way,
// Arabic-Indic digits with ٫ and ٬ — by src/lib/parseAmount.ts, where the rule for an ambiguous "1.284" / "1,284" lives.
function centsToText(cents: number | null): string {
  if (cents == null) return '';
  const neg = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const euros = Math.floor(abs / 100);
  const rest = abs % 100;
  return `${neg}${euros},${rest.toString().padStart(2, '0')}`;
}
export function textToCents(text: string, lang: Lang): number | null {
  return parseAmount(text, lang);
}

export function AmountInput({ valueCents, onChange, autoFocus, initialText, testID, label }: { valueCents: number | null; onChange: (cents: number | null, text: string) => void; autoFocus?: boolean; initialText?: string; testID?: string; label?: string }) {
  const lang = useSession((s) => s.lang);
  const { color, radius } = useTheme();
  // initialText: the field's seed value is typed text, not a formatted number (prototype/parts/5-sheets.html:20
  // Sheet/Check's `value="80"` vs :56 Sheet/IncomeEdit's `value="3300,00"` — two different literal seeds,
  // not one formatting rule "whole euros never show decimals" (IncomeEdit's does), so Check passes its
  // own seed text rather than have centsToText reformat 8000 into "80,00").
  const [text, setText] = useState(() => initialText ?? centsToText(valueCents));
  const { ring, inputStyle, focusProps } = useFocusRing();
  return (
    // prototype/parts/1-head.html:124 `.phone[dir="rtl"] .amount-input{direction:ltr;unicode-bidi:isolate}`
    // + line 125 `text-align:start` — in Arabic the whole box stays exactly as it renders in English
    // (€ first, left-anchored, no mirroring), the same treatment MoneyText/LtrText give every amount.
    <View testID={testID} style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 64, borderRadius: radius.input, backgroundColor: color.paper, borderWidth: 1, borderColor: color.rule, paddingHorizontal: 16, direction: 'ltr' }, ring]}>
      <LtrText style="amount-l" weight="500" color={color['ink-3']} textStyle={{ fontSize: 28, lineHeight: 32 }}>{'€'}</LtrText>
      <TextInput
        value={text}
        onChangeText={(v) => {
          setText(v);
          onChange(textToCents(v, lang), v);
        }}
        inputMode="decimal"
        autoFocus={autoFocus}
        {...focusProps}
        placeholder={localizeText('0,00', lang)} // as the prototype's placeholder reads in the language ("0.00", "٠٫٠٠")
        placeholderTextColor={color['ink-3']}
        accessibilityLabel={label ?? t('amount', lang)}
        testID={testID && `${testID}-input`}
        style={[inputStyle, { flex: 1, minWidth: 0, fontSize: 28, lineHeight: 32, fontFamily: fontFamily(lang, '600', 'display', true), color: color.ink, fontVariant: ['tabular-nums'], writingDirection: 'ltr', textAlign: 'left' }]}
      />
    </View>
  );
}
