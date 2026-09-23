import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';

// `meta` is the plain-text right side (prototype's `.t-section` + `.t-meta.ink-2` pair, e.g.
// SettingsMail's "Afzenders" · "12 actief" — task-5-brief.md); `link` wins when both are given, same
// as the prototype never combines a link and a meta count on one section-header.
export function SectionHeader({ title, link, meta, first, marginTop }: { title: string; link?: { label: string; onPress: () => void }; meta?: string; first?: boolean; marginTop?: number }) {
  const { color, space } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: marginTop ?? (first ? 8 : space.section), marginBottom: 10 }}>
      <Txt style="section">{title}</Txt>
      {link ? (
        <Press onPress={link.onPress}>
          <Txt weight="500" color={color.brand} textStyle={{ fontSize: 14, lineHeight: 20 }}>{link.label}</Txt>
        </Press>
      ) : meta ? (
        <Txt style="meta" color={color['ink-2']}>{meta}</Txt>
      ) : null}
    </View>
  );
}
