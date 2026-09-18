import { View } from 'react-native';
import type { ReactNode } from 'react';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { dirOf } from '@/i18n';

export function ScreenHeader({ title, sync, icons, back, right }: { title?: string; sync?: ReactNode; icons?: { name: IconName; onPress: () => void; count?: number; label: string }[]; back?: { label: string; onPress: () => void }; right?: ReactNode }) {
  const { color, space } = useTheme();
  const lang = useSession((s) => s.lang);
  const rtl = dirOf(lang) === 'rtl';
  return (
    <View style={{ flexDirection: 'row', alignItems: back ? 'center' : 'flex-start', gap: 12, paddingTop: 12, paddingHorizontal: space.screen, paddingBottom: 8 }}>
      {back ? (
        <>
          <Press onPress={back.onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 32, marginStart: -4 }}>
            <Icon name="chev-l" size={20} color={color.brand} style={rtl ? { transform: [{ scaleX: -1 }] } : undefined} />
            <Txt weight="500" color={color.brand}>{back.label}</Txt>
          </Press>
          <View style={{ flex: 1 }} />
        </>
      ) : (
        <View style={{ flex: 1, minWidth: 0 }}>
          {title && <Txt style="title">{title}</Txt>}
          {sync}
        </View>
      )}
      {right}
      {icons && icons.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 4, marginEnd: -8 }}>
          {icons.map((ic) => <IconButton key={`${ic.name}-${ic.label}`} {...ic} />)}
        </View>
      )}
    </View>
  );
}
