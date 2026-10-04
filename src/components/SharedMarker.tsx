import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Chip } from './Chip';
import { MoneyText } from './MoneyText';
import { MemberAvatarDot } from './MemberAvatarDot';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t, tr } from '@/i18n';
import type { MarkerView } from '@/sharing/markerView';

const WORDS = { added: 'added by', ticked: 'ticked by', changed: 'changed by' } as const;

// prototype `.by[data-component=SharedMarker]`: a 22 px avatar in the member's colour, "added by / ticked by / changed by", the name as
// written and the time (never mirrored), 13/18 in ink-2 with a 6 px gap.
export function SharedMarker({ m }: { m: MarkerView }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const text = { fontSize: 13, lineHeight: 18 } as const;
  return (
    <View testID="shared-marker" accessible accessibilityLabel={`${tr(WORDS[m.kind], lang)} ${m.name}, ${m.time}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <MemberAvatarDot name={m.name} hue={m.hue} />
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

/** `.by[data-component=SharedMarker]` on a shared fixed cost's row: the other member's avatar, "shared · your share" and the amount. */
export function YourShareMarker({ name, hue, cents }: { name: string; hue: string; cents: number }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const text = { fontSize: 13, lineHeight: 18 } as const;
  return (
    <View testID="shared-marker" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
      <MemberAvatarDot name={name} hue={hue} />
      <Txt color={color['ink-2']} textStyle={text}>{t('shared-your-share', lang)}</Txt>
      <MoneyText cents={cents} size="meta" color={color['ink-2']} />
    </View>
  );
}
