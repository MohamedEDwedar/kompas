import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Button } from './Button';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';

export function EmptyState({ icon, text, action, paddingTop, paddingBottom }: { icon: IconName; text: string; action?: { label: string; onPress: () => void }; paddingTop?: number; paddingBottom?: number }) {
  const { color } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: 12, paddingTop: paddingTop ?? 48, paddingBottom: paddingBottom ?? 48, paddingHorizontal: 16 }}>
      <View style={{ width: 56, height: 56, padding: 16, borderRadius: 18, backgroundColor: color['brand-soft'], alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={24} color={color.brand} />
      </View>
      <Txt style="body" textStyle={{ textAlign: 'center' }}>{text}</Txt>
      {action && <Button label={action.label} variant="secondary" autoWidth onPress={action.onPress} style={{ minWidth: 200 }} />}
    </View>
  );
}
