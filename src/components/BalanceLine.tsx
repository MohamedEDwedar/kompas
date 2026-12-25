import { View } from 'react-native';
import { List } from './List';
import { AvatarStack } from './MemberAvatar';
import { MoneyText } from './MoneyText';
import { Press } from './primitives/Pressable';
import { Txt } from './primitives/Txt';
import { RowChevron } from './Icon';
import type { BalanceLineModel } from '@/hooks/useBalanceLine';
import { useTheme } from '@/lib/theme';

// prototype/parts/7b-extra-js.html BalanceLine (Clarity C8): under "Can I afford it?" one row that says who owes whom, whole and in words; it opens Plan → Shared.
// With several pairs no sentence fits: "Net balance" with its amount.
export function BalanceLine({ line, others, onPress }: { line: BalanceLineModel; others: { name: string; hue: string }[]; onPress: () => void }) {
  const { size } = useTheme();
  return (
    <View testID="balance-line" style={{ marginTop: 12 }}>
      <List card>
        <Press onPress={onPress}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size.row, paddingVertical: 8, width: '100%' }}>
            <AvatarStack members={others} />
            <Txt weight="500" textStyle={{ flex: 1, minWidth: 0 }}>{line.text}</Txt>
            {line.kind === 'net' && <MoneyText cents={line.cents} size="m" sign="plus" />}
            <RowChevron />
          </View>
        </Press>
      </List>
    </View>
  );
}
