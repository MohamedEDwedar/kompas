import { TextInput, View, type KeyboardTypeOptions } from 'react-native';
import type { ReactNode } from 'react';
import { LtrText } from './LtrText';
import { Txt } from './Txt';
import { Press } from './Pressable';
import { Icon } from '../Icon';
import { useFocusRing } from './focusRing';
import { useTheme, fontFamily } from '@/lib/theme';
import { useSession } from '@/state/session';

// prototype/parts/1-head.html:275-278 `.field` / `.input`: a 14px ink-2 label above a 48px sheet-bg row.
// Not a cataloged `data-component` (the prototype's sheets markup never tags `.field`/`.input`), so this
// is a plain shared helper rather than a registered sheets/ component — every text field in Task 8's six
// sheets (Wish's "Wat", Cash's "Notitie", IncomeEdit's "Naam"/"Dag", ...) reuses it instead of duplicating
// the row's styling six times.
export function FieldShell({ label, children }: { label: string; children: React.ReactNode }) {
  const { color } = useTheme();
  return (
    <View style={{ marginTop: 16 }}>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{label}</Txt>
      {children}
    </View>
  );
}

// `readOnly` shows the value as static (LTR-forced) text, for a value never edited in place;
// `ltr` forces the input itself left-to-right (URLs, keys, times); `secure` masks it; `trailing` sits after it in the
// row; `error` is the inline `over` line under the field (kompas-ui-spec.md §5.27, prototype sh-provider).
export function TextField({
  label, value, onChangeText, placeholder, autoFocus, keyboardType, testID, raw, secure, readOnly, ltr, trailing, error, onBlur,
}: {
  label: string; value: string; onChangeText?: (v: string) => void; placeholder?: string; autoFocus?: boolean; keyboardType?: KeyboardTypeOptions; testID?: string;
  /** Pasted machine text (a key, a token): several lines kept as pasted, no autocorrect or capitals. */
  raw?: boolean;
  secure?: boolean; readOnly?: boolean; ltr?: boolean; trailing?: ReactNode; error?: string | null; onBlur?: () => void;
}) {
  const lang = useSession((s) => s.lang);
  const { color, radius } = useTheme();
  const { ring, inputStyle, focusProps } = useFocusRing();
  return (
    <FieldShell label={label}>
      <View style={[{ ...(raw ? { minHeight: 48, maxHeight: 120, paddingVertical: 10 } : { height: 48 }), flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.input, backgroundColor: color.sheet, borderWidth: 1, borderColor: color.rule, paddingHorizontal: 14 }, ring]}>
        {readOnly ? (
          <LtrText color={color.ink} textStyle={{ flex: 1, fontSize: 16, lineHeight: 20 }} accessibilityLabel={label}>{value}</LtrText>
        ) : (
          <TextInput
            testID={testID}
            value={value}
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={color['ink-3']}
            autoFocus={autoFocus}
            keyboardType={keyboardType}
            secureTextEntry={secure}
            {...(raw ? { multiline: true, autoCorrect: false, autoCapitalize: 'none' as const, spellCheck: false } : {})}
            {...focusProps}
            onBlur={() => { focusProps.onBlur(); onBlur?.(); }}
            accessibilityLabel={label}
            style={[inputStyle, { flex: 1, minWidth: 0, fontSize: 16, color: color.ink, fontFamily: fontFamily(lang, '400') }, raw && { textAlignVertical: 'top' }, ltr && { writingDirection: 'ltr', textAlign: 'left' }]}
          />
        )}
        {trailing}
      </View>
      {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
    </FieldShell>
  );
}

// The prototype's category/frequency `<select>` (e.g. Check's "Categorie (optioneel)"): the same visual
// row (`.input` + a trailing chevron); React Native has no <select>, so `onPress` opens the caller's
// picker (Check opens the category picker sheet with an `onSelect`).
export function SelectField({ label, valueLabel, onPress }: { label: string; valueLabel: string; onPress: () => void }) {
  const { color, radius } = useTheme();
  return (
    <FieldShell label={label}>
      <Press
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityValue={{ text: valueLabel }}
        style={{ height: 48, borderRadius: radius.input, backgroundColor: color.sheet, borderWidth: 1, borderColor: color.rule, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6 }}
      >
        {/* prototype/parts/5-sheets.html:21 is a native <select>: the browser's own dropdown arrow sits
            right after the value text, not pinned to the field's far edge (no space-between). */}
        <Txt numberOfLines={1} textStyle={{ flexShrink: 1 }}>{valueLabel}</Txt>
        <Icon name="chev-d" size={18} color={color['ink-2']} />
      </Press>
    </FieldShell>
  );
}
