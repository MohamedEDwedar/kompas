import { View } from 'react-native';
import { ScreenHeader } from './ScreenHeader';
import { EmptyState } from './EmptyState';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';

// A detail screen whose id doesn't resolve (a stale link, a deleted row): the screen's own back header,
// so there is always a way back, and an empty state that says what happened with one button (AGENTS.md
// §3 "empty states are instructions with one button"). Shared by PlanFixedDetail, TransactionDetail,
// ReceiptDetail and ReceiptReview; the strings come from the prototype dictionaries (10-extra-i18n.html).
// Prototype: `#s-tx-detail-notfound` (4b-extra-screens.html), the EmptyState inside the padded `.scroll`.
export function NotFound({ testID, back, icon, text, action }: {
  testID: string;
  back: { label: string; onPress: () => void };
  icon: IconName;
  text: string;
  action: { label: string; onPress: () => void };
}) {
  const { color, space } = useTheme();
  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={back} />
      <View style={{ paddingHorizontal: space.screen }}>
        <EmptyState icon={icon} text={text} action={action} />
      </View>
    </View>
  );
}
