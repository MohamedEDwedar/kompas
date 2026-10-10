import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Card } from './Card';
import { MoneyText } from './MoneyText';
import { MemberAvatarDot } from './MemberAvatarDot';
import { Chip } from './Chip';
import { Button } from './Button';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

// prototype `[data-component=YourShare]` (Screen/PlanFixedDetail-Shared): my share of a shared fixed cost, who it is shared with and the
// ratio, and where it counts (Today's safe to spend).
export function YourShare({ cents, ratio, others, onStop }: { cents: number; ratio: string; others: { name: string; hue: string }[]; onStop?: () => void }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  return (
    <Card padded={false} style={{ paddingVertical: 12, paddingHorizontal: 16 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
        <Txt style="meta" color={color['ink-2']}>{t('your-share', lang)}</Txt>
        <MoneyText cents={cents} size="l" />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 32 }}>
        {others.length ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
              <Txt style="meta" color={color['ink-2']}>{t('shared-with-2', lang)}</Txt>
              {others.map((o) => (
                <View key={o.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <MemberAvatarDot name={o.name} hue={o.hue} />
                  <Txt color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18 }}>{o.name}</Txt>
                </View>
              ))}
            </View>
            <View style={{ direction: 'ltr' }}><Chip label={ratio} sm /></View>
          </>
        ) : <Txt style="meta" color={color['ink-2']}>{t('no-one-else-is-in-the-household', lang)}</Txt>}
      </View>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 6 }}>{t('left-to-spend-on-today-uses-your-share', lang)}</Txt>
      {onStop && <Button label={t('stop-sharing', lang)} variant="text" color={color.over} padding={0} style={{ marginTop: 8, alignSelf: 'flex-start' }} onPress={onStop} />}
    </Card>
  );
}
