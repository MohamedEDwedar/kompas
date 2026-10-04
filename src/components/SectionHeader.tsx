import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';

// `meta` is the plain-text right side (prototype's `.t-section` + `.t-meta.ink-2` pair, e.g.
// SettingsMail's "Afzenders" · "12 actief" — task-5-brief.md); `link` wins when both are given, same
// as the prototype never combines a link and a meta count on one section-header.
// `note`: `.section-header .t-section small` — a 13/18 ink-2 aside after the title (Today's "Budgetten nog 11 dagen").
export function SectionHeader({ title, link, meta, note, first, marginTop }: { title: string; link?: { label: string; onPress: () => void }; meta?: string; note?: string; first?: boolean; marginTop?: number }) {
  const { color, space } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: marginTop ?? (first ? 8 : space.section), marginBottom: 10 }}>
      {note ? (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexShrink: 1 }}>
          <Txt style="section">{title}</Txt>
          <Txt color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18 }}>{note}</Txt>
        </View>
      ) : (
        // flexGrow: Android measures some semibold titles a few px short and wraps the last word under the next card.
        <Txt style="section" textStyle={{ flexGrow: 1, flexShrink: 1 }}>{title}</Txt>
      )}
      {link ? (
        <Press onPress={link.onPress} hitSlop={{ top: 14, bottom: 14, left: 12, right: 12 }}>
          <Txt weight="500" color={color.brand} textStyle={{ fontSize: 14, lineHeight: 20 }}>{link.label}</Txt>
        </Press>
      ) : meta ? (
        <Txt style="meta" color={color['ink-2']}>{meta}</Txt>
      ) : null}
    </View>
  );
}
