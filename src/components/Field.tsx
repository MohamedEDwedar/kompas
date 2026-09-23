import type { ReactNode } from 'react';
import { TextInput, View } from 'react-native';
import { FieldShell } from './primitives/Field';
import { LtrText } from './primitives/LtrText';
import { Txt } from './primitives/Txt';
import { useFocusRing } from './primitives/focusRing';
import { useTheme, fontFamily } from '@/lib/theme';
import { useSession } from '@/state/session';

// prototype/parts/1-head.html:269-274 `.field`/`.input`: label (14/20 ink-2, margin-bottom 6) above a
// 48px sheet-bg row (radius.input, 1px rule border, padding 0 14, gap 10); `.input:focus-within` turns
// the border brand and adds a 3px brand-soft ring — RN has no `:focus-within`, so focus state is
// tracked locally. `readOnly` shows the value as static (LTR-forced) text instead of a TextInput, for
// masked/secret values that are never edited in place. `ltr` forces the input itself LTR (URLs, keys,
// times), independent of `readOnly`. The "label above a row, margin-top 16" shell is
// `primitives/Field.tsx`'s `FieldShell` (renamed from `Field` per controller ruling — `Field` is this
// module's canonical export now, built for the sheets in Task 8) — reused here rather than duplicated;
// this component adds the settings-specific row (focus ring, secure/readOnly/ltr/trailing) that
// `primitives/Field.tsx`'s TextField doesn't need.
// `error`: kompas-ui-spec.md §5.27's inline `over` line under the field (prototype sh-provider).
export function Field({ label, value, placeholder, onChange, secure, readOnly, ltr, trailing, testID, error }: { label: string; value?: string; placeholder?: string; onChange?: (v: string) => void; secure?: boolean; readOnly?: boolean; ltr?: boolean; trailing?: ReactNode; testID?: string; error?: string | null }) {
  const lang = useSession((s) => s.lang);
  const { color, radius } = useTheme();
  const { ring, inputStyle, focusProps } = useFocusRing();
  return (
    <FieldShell label={label}>
      <View
        style={[
          { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, borderRadius: radius.input, backgroundColor: color.sheet, borderWidth: 1, borderColor: color.rule, paddingHorizontal: 14 },
          ring,
        ]}
      >
        {readOnly ? (
          <LtrText color={color.ink} textStyle={{ flex: 1, fontSize: 16, lineHeight: 20 }}>{value}</LtrText>
        ) : (
          <TextInput
            value={value}
            onChangeText={onChange}
            placeholder={placeholder}
            placeholderTextColor={color['ink-3']}
            secureTextEntry={secure}
            {...focusProps}
            testID={testID && `${testID}-input`}
            style={[inputStyle, { flex: 1, minWidth: 0, fontSize: 16, color: color.ink, fontFamily: fontFamily(lang, '400') }, ltr && { writingDirection: 'ltr', textAlign: 'left' }]}
          />
        )}
        {trailing}
      </View>
      {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
    </FieldShell>
  );
}
