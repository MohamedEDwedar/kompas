import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Card } from './Card';
import { MoneyText } from './MoneyText';
import { MemberAvatarDot } from './MemberAvatarDot';
import { Chip } from './Chip';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { paidByMember } from '@/i18n/compose';
import { t } from '@/i18n';

// prototype/parts/7b-extra-js.html `[data-component=YourShare]` (Screen/PlanFixedDetail-Theirs): my part of a cost that another member pays, who shares it, the ratio, and why there is no switch
// here: the split is theirs to change. `payer` null: they are not in the household any more.
export function YourShare({ cents, ratio, others, payer }: { cents: number; ratio: string; others: { name: string; hue: string }[]; payer?: string | null }) {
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
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, flexShrink: 1 }}>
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
      {payer && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 6 }}>{paidByMember(payer, lang)}</Txt>}
    </Card>
  );
}
