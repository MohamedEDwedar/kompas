import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { View } from 'react-native';
import { Card } from './Card';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { CycleBars } from './charts/CycleBars';
import { useTheme, categoryColor } from '@/lib/theme';
import { t } from '@/i18n';

// prototype/parts/4b-extra-screens.html Screen/StoreDetail `.card[data-component=StoreFigure]`: this period's spend
// (`.t-amount-xl`), "12 months € … · avg € … per purchase", and the last 12 months as `.bars12.store` (72 px, the
// current month in the store's category colour) over the first and last month. All text comes in made.
export function StoreFigure({ amount, meta, bars, categoryKey, kicker }: { kicker?: string; amount: string; meta: string; bars: { values: number[]; max: number; start: string; end: string }; categoryKey: string | null }) {
  const { color } = useTheme();
  return (
    <Card padded={false} style={{ marginTop: 16, paddingTop: 14, paddingHorizontal: 16, paddingBottom: 12 }}>
      <Txt style="kicker" color={color['ink-2']}>{kicker ?? t('this-period')}</Txt>
      <LtrText testID="store-cycle-amount" style="amount-xl">{amount}</LtrText>
      <Txt style="meta" color={color['ink-2']}>{meta}</Txt>
      <CycleBars values={bars.values} max={bars.max} currentIndex={bars.values.length - 1} currentColor={categoryColor(categoryKey ?? CATEGORY_KEY.other)} height={72} marginTop={14} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
        <Txt style="small" color={color['ink-2']}>{bars.start}</Txt>
        <Txt style="small" color={color['ink-2']}>{bars.end}</Txt>
      </View>
    </Card>
  );
}
