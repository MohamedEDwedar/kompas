import { TextInput, View, type KeyboardTypeOptions } from 'react-native';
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

export function TextField({
  label, value, onChangeText, placeholder, autoFocus, keyboardType,
}: {
  label: string; value: string; onChangeText: (v: string) => void; placeholder?: string; autoFocus?: boolean; keyboardType?: KeyboardTypeOptions;
}) {
  const lang = useSession((s) => s.lang);
  const { color, radius } = useTheme();
  const { ring, focusProps } = useFocusRing();
  return (
    <FieldShell label={label}>
      <View style={[{ height: 48, borderRadius: radius.input, backgroundColor: color.sheet, borderWidth: 1, borderColor: color.rule, paddingHorizontal: 14, justifyContent: 'center' }, ring]}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={color['ink-3']}
          autoFocus={autoFocus}
          keyboardType={keyboardType}
          {...focusProps}
          accessibilityLabel={label}
          style={{ outlineStyle: 'solid', outlineWidth: 0, fontSize: 16, color: color.ink, fontFamily: fontFamily(lang, '400') }}
        />
      </View>
    </FieldShell>
  );
}

// The prototype's category/frequency `<select>` (e.g. Check's "Categorie (optioneel)"): a plain HTML
// select has no native React Native equivalent, so this cycles through `options` on press — same visual
// row (`.input` + a trailing chevron), no extra dependency. ponytail: cycling, not a real dropdown/sheet;
// upgrade to opening sh-category (a later task) if this needs search or a long list.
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
