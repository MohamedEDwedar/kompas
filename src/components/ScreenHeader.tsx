import { View } from 'react-native';
import { useRef, type ReactNode } from 'react';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { BrandMini } from './BrandMini';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { dirOf, t } from '@/i18n';
import { useOverlay } from '@/state/overlay';

// `menu` (the tab roots, spec 2026-09-27 §2.1): `.header .h-left` starts with the menu button, which opens the
// side navigation (the overlay store's 'menu' sheet) — `.h-left:has(> .menu){display:flex;align-items:center;gap:12px}`.
// `sky`: `.screen.sky .header .t-title{display:none}` + `.screen.sky .brandbar + .header{padding:2px 0 0}` —
// the brand bar and the active tab already name the screen.
export function ScreenHeader({ title, sync, icons, back, right, afterBrandBar, sky, menu }: { title?: string; sync?: ReactNode; icons?: { name: IconName; onPress: () => void; count?: number; label: string }[]; back?: { label: string; onPress: () => void }; right?: ReactNode; afterBrandBar?: boolean; sky?: boolean; menu?: boolean }) {
  const { color, space } = useTheme();
  const lang = useSession((s) => s.lang);
  const openSheet = useOverlay((s) => s.openSheet);
  const menuRef = useRef<View>(null);
  const rtl = dirOf(lang) === 'rtl';
  // prototype/parts/1-head.html:117 `.brandbar + .header{padding-top:10px}` — a header directly
  // below a BrandBar gets 10px, not the plain header's 12px.
  return (
    <View style={{ flexDirection: 'row', alignItems: back ? 'center' : 'flex-start', gap: 12, paddingTop: sky ? 2 : afterBrandBar ? 10 : 12, paddingHorizontal: space.screen, paddingBottom: sky ? 0 : 8 }}>
      {back ? (
        <>
          <Press testID="header-back" onPress={back.onPress} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 32, marginStart: -4 }}>
            <Icon name="chev-l" color={color.brand} style={rtl ? { transform: [{ scaleX: -1 }] } : undefined} />
            <Txt weight="500" color={color.brand}>{back.label}</Txt>
          </Press>
          <View style={{ flex: 1 }} />
        </>
      ) : (
        <View style={[{ flex: 1, minWidth: 0 }, menu && { flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
          {menu && <IconButton ref={menuRef} name="menu" label={t('menu', lang)} glass={sky} hitSlop={2} onPress={() => openSheet('menu', { returnFocus: menuRef.current })} />}
          {title && !sky && <Txt style="title" textStyle={menu ? { flexShrink: 1 } : undefined}>{title}</Txt>}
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
