import { View } from 'react-native';
import type { ReactNode } from 'react';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { BrandMini } from './BrandMini';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { dirOf } from '@/i18n';

// `sky`: `.screen.sky .header .t-title{display:none}` + `.screen.sky .brandbar + .header{padding:2px 0 0}` —
// the brand bar and the active tab already name the screen.
export function ScreenHeader({ title, sync, icons, back, right, afterBrandBar, sky }: { title?: string; sync?: ReactNode; icons?: { name: IconName; onPress: () => void; count?: number; label: string }[]; back?: { label: string; onPress: () => void }; right?: ReactNode; afterBrandBar?: boolean; sky?: boolean }) {
  const { color, space } = useTheme();
  const lang = useSession((s) => s.lang);
  const rtl = dirOf(lang) === 'rtl';
  // prototype/parts/1-head.html:117 `.brandbar + .header{padding-top:10px}` — a header directly
  // below a BrandBar gets 10px, not the plain header's 12px.
  return (
    <View style={{ flexDirection: 'row', alignItems: back ? 'center' : 'flex-start', gap: 12, paddingTop: sky ? 2 : afterBrandBar ? 10 : 12, paddingHorizontal: space.screen, paddingBottom: sky ? 0 : 8 }}>
      {back ? (
        <>
          <Press onPress={back.onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 32, marginStart: -4 }}>
            <Icon name="chev-l" color={color.brand} style={rtl ? { transform: [{ scaleX: -1 }] } : undefined} />
            <Txt weight="500" color={color.brand}>{back.label}</Txt>
          </Press>
          <View style={{ flex: 1 }} />
        </>
      ) : (
        <View style={{ flex: 1, minWidth: 0 }}>
          {title && !sky && <Txt style="title">{title}</Txt>}
          {sync}
        </View>
      )}
      {right}
      {icons && icons.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 4, marginEnd: -8 }}>
          {icons.map((ic) => <IconButton key={`${ic.name}-${ic.label}`} {...ic} />)}
        </View>
      )}
      {/* prototype/parts/7-js.html: every `.header.sub` gets a brand-mini appended last, after any
          right-side content (receipt-detail's "Edit" button included) — back-only headers get it too. */}
      {back && <BrandMini />}
    </View>
  );
}
