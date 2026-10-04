import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Chip } from './Chip';
import { useTheme, categoryColor, tint, mix } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t, tr } from '@/i18n';
import type { MarkerView } from '@/sharing/markerView';

const WORDS = { added: 'added by', ticked: 'ticked by', changed: 'changed by' } as const;

// prototype `.by[data-component=SharedMarker]`: a 22 px avatar in the member's colour, "added by / ticked by / changed by", the name as
// written and the time (never mirrored), 13/18 in ink-2 with a 6 px gap.
export function SharedMarker({ m }: { m: MarkerView }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const c = m.hue === 'brand' ? color.brand : categoryColor(m.hue);
  const text = { fontSize: 13, lineHeight: 18 } as const;
  return (
    <View testID="shared-marker" accessible accessibilityLabel={`${tr(WORDS[m.kind], lang)} ${m.name}, ${m.time}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: tint(c, 0.14), alignItems: 'center', justifyContent: 'center' }}>
        <Txt weight="600" color={mix(c, color.ink, 0.7)} textStyle={{ fontSize: 11, lineHeight: 11 }}>{m.name.trim().slice(0, 1).toUpperCase()}</Txt>
      </View>
      <Txt color={color['ink-2']} textStyle={text}>{tr(WORDS[m.kind], lang)}</Txt>
      <Txt color={color['ink-2']} textStyle={text}>{m.name}</Txt>
      <Txt color={color['ink-2']} textStyle={text}>·</Txt>
      <LtrText color={color['ink-2']} textStyle={text}>{m.time}</LtrText>
    </View>
  );
}

/** The lock chip of a Private row (`.chip.sm` with the lock icon). */
export function PrivateChip() {
  const lang = useSession((s) => s.lang);
  return <Chip sm ci icon="lock" label={t('private', lang)} />;
}
