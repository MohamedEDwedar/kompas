import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Card } from './Card';
import { Chip } from './Chip';
import { MoneyText } from './MoneyText';
import { StoreAvatarStack } from './StoreMarks';
import { Press } from './primitives/Pressable';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// `.card.plan-teaser` keeps the card's own 4px 16px padding (no inline override).
// The plan figures of Screen/ListDetail-Prices (`PlanTeaser`), -Plan (`PlanSummary`) and Sheet/Plan (`PlanCard`): the plan's
// name, its total, that it is cheaper than the usual store when that is sure (in words, never an amount: ruling S-53), and (the card) the stores it
// stops at, how many items are priced and how many of those prices are a guess.
// The words come made by the screen.
const Row = ({ children, gap = 8 }: { children: ReactNode; gap?: number }) => <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap }}>{children}</View>;

/** A plan's name and its amount, which goes to the next line when both do not fit: at 200 % text it ran past the edge of the card. */
const HEAD = { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: 12, minHeight: 32 } as const;

export function PlanTeaser({ title, cents, stores, onPress }: { title: string; cents: number; stores: string; onPress: () => void }) {
  const { color, radius, shadow } = useTheme();
  return (
    <Press onPress={onPress} accessibilityRole="button" testID="plan-teaser" style={[{ marginTop: 12, width: '100%', backgroundColor: color.sheet, borderRadius: radius.card, paddingVertical: 4, paddingHorizontal: 16 }, boxShadow(shadow.card)]}>
      <View testID="plan-head" style={HEAD}>
        <Txt style="section">{title}</Txt>
        <MoneyText cents={cents} size="l" />
      </View>
      <View style={{ marginTop: 2 }}>
        <Txt style="meta" color={color['ink-2']}>{stores}</Txt>
      </View>
    </Press>
  );
}

export function PlanSummary({ title, change, cents, cheaper, meta, onChange }: { title: string; change: string; cents: number; cheaper?: string; meta: string; /** Without it there is nothing to choose from: the prices are no longer kept. */ onChange?: () => void }) {
  const { color } = useTheme();
  return (
    <Card testID="plan-summary" padded={false} style={{ marginTop: 12, paddingVertical: 14, paddingHorizontal: 16 }}>
      <View testID="plan-head" style={HEAD}>
        <Txt style="section">{title}</Txt>
        {onChange ? <Press onPress={onChange} accessibilityRole="link"><Txt weight="500" color={color.brand} textStyle={{ fontSize: 14, lineHeight: 20 }}>{change}</Txt></Press> : null}
      </View>
      <View style={{ marginTop: 4 }}><MoneyText cents={cents} size="xl" /></View>
      <Txt style="meta" color={color['ink-2']}>{meta}</Txt>
      {cheaper ? <View style={{ marginTop: 8 }}><Row><Chip sm brand label={cheaper} /></Row></View> : null}
    </Card>
  );
}

export function PlanCard({ id, title, cents, stores, cheaper, priced, estimated, note, selected, onPress }: { id: string; title: string; cents: number; stores: string[]; cheaper?: string; priced: string; estimated?: string; note?: string; selected: boolean; onPress: () => void }) {
  const { color, radius, shadow } = useTheme();
  return (
    <Press onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: selected }} testID={`plan-${id}`}
      style={[{ width: '100%', backgroundColor: selected ? color['brand-soft'] : color.sheet, borderRadius: radius.card, borderWidth: 2, borderColor: selected ? color.brand : 'transparent', paddingVertical: 14, paddingHorizontal: 16 }, boxShadow(shadow.card)]}>
      <View testID="plan-head" style={HEAD}>
        <Txt style="section">{title}</Txt>
        <MoneyText cents={cents} size="l" />
      </View>
      <View style={{ marginTop: 4 }}>
        <Row><StoreAvatarStack names={stores} />{cheaper ? <Chip sm brand label={cheaper} /> : null}<Txt style="meta" color={color['ink-2']}>{priced}</Txt>{estimated ? <Chip sm label={estimated} /> : null}</Row>
      </View>
      {note ? <Txt style="small" color={color['ink-2']} textStyle={{ marginTop: 6 }}>{note}</Txt> : null}
    </Press>
  );
}
