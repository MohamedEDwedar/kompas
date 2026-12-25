import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { LtrText } from './primitives/LtrText';
import { useFocusRing } from './primitives/focusRing';
import { useTheme, fontFamily } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { parseAmount } from '@/lib/parseAmount';
import { prefillAmount } from '@/lib/money';
import { resolveDigits } from '@/lib/format';
import { t, localizeText } from '@/i18n';

// prototype/parts/1-head.html:277-280 `.amount-input`: 64px row, paper bg, rule border, a 500/28px
// ink-3 euro sign and 600/28px tabular digits. A seeded value is in the owner's notation without the currency or grouping
// (prefillAmount: English "3300.00", Dutch "3300,00", Arabic "٣٣٠٠٫٠٠"), as the prototype's amount inputs show it
// (amountInputText); the placeholder follows the language too. What the owner types is read in any convention — "12.50" or
// "12,50", thousands grouped either way, Arabic-Indic digits with ٫ and ٬ — by src/lib/parseAmount.ts, where the rule for
// an ambiguous "1.284" / "1,284" lives.
export function textToCents(text: string, lang: Lang): number | null {
  return parseAmount(text, lang);
}

// `unit`: '%' for a part in percent (PartnerPart), two decimals as an amount has.
// `placeholderCents`: the amount an empty field stands for (what is set aside when the owner types none).
export function AmountInput({ valueCents, onChange, autoFocus, initialText, testID, label, placeholderCents, unit = '€' }: { unit?: '€' | '%'; valueCents: number | null; onChange: (cents: number | null, text: string) => void; autoFocus?: boolean; initialText?: string; testID?: string; label?: string; placeholderCents?: number }) {
  const lang = useSession((s) => s.lang);
  // Arabic-Indic digits take the Arabic display face (Fraunces has no Arabic-Indic figures), as Txt and MoneyText (review M4).
  const arabDigits = useSession((s) => resolveDigits(lang, s.digits) === 'arab');
  const { color, radius } = useTheme();
  // initialText: a seed that is not valueCents with its cents (prototype/parts/5-sheets.html:20 Sheet/Check's `value="80"`
  // vs :56 Sheet/IncomeEdit's `value="3300,00"` — whole euros there, prefillAmount(…, { whole: true })), or text the owner
  // typed before a sheet reopened.
  const [text, setText] = useState(() => initialText ?? (valueCents == null ? '' : prefillAmount(valueCents, { lang })));
  const { ring, inputStyle, focusProps } = useFocusRing();
  return (
    // prototype/parts/1-head.html:124 `.phone[dir="rtl"] .amount-input{direction:ltr;unicode-bidi:isolate}`
    // + line 125 `text-align:start` — in Arabic the whole box stays exactly as it renders in English
    // (€ first, left-anchored, no mirroring), the same treatment MoneyText/LtrText give every amount.
    <View testID={testID} style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 64, borderRadius: radius.input, backgroundColor: color.paper, borderWidth: 1, borderColor: color.rule, paddingHorizontal: 16, direction: 'ltr' }, ring]}>
      <LtrText style="amount-l" weight="500" color={color['ink-3']} textStyle={{ fontSize: 28, lineHeight: 32 }}>{unit}</LtrText>
      <TextInput
        value={text}
        onChangeText={(v) => {
          setText(v);
          onChange(textToCents(v, lang), v);
        }}
        inputMode="decimal"
        autoFocus={autoFocus}
        {...focusProps}
        placeholder={placeholderCents != null ? prefillAmount(placeholderCents, { lang }) : localizeText('0,00', lang)} // as the prototype's placeholder reads in the language ("0.00", "٠٫٠٠")
        placeholderTextColor={color['ink-3']}
        accessibilityLabel={label ?? t('amount', lang)}
        testID={testID && `${testID}-input`}
        style={[inputStyle, { flex: 1, minWidth: 0, fontSize: 28, lineHeight: 32, fontFamily: fontFamily(lang, '600', 'display', !arabDigits), color: color.ink, fontVariant: ['tabular-nums'], writingDirection: 'ltr', textAlign: 'left' }]}
      />
    </View>
  );
}
