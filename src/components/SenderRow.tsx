import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Avatar } from './Avatar';
import { Chip } from './Chip';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t, tr } from '@/i18n';

// prototype/parts/4c-extra-screens.html:172-176 (Screen/SettingsMail, data-component="SenderRow"): a
// plain `.row` (56px, not the `.row.two` 64px other settings rows use) even though it shows l1+l2 —
// task-5-brief.md's own interface comment says so ("`.row` 56: Avatar, name 500, sub meta ink-2, Chip
// status sm").
export function SenderRow({ name, initials, categoryKey, sub, status }: {
  name: string;
  initials: string;
  categoryKey: string;
  sub: string;
  status: 'active' | 'proposed' | 'blocked';
}) {
  const { color, size } = useTheme();
  const lang = useSession((s) => s.lang);

  // Only 'active' has prototype markup and an i18n id (every sender this task's data renders is
  // active — the mail model's five bol.com/Klarna/Coolblue/Netflix/Tikkie rows). 'proposed'/'blocked'
  // are accepted here only so /plan/confirm's own sender list (a different task) can reuse this
  // component; with no prototype chip and no dedicated i18n id for the bare word, they fall back to
  // the untranslated Dutch through tr() — the same documented fallback useSettingsDemo.ts's HUB_DEFS
  // uses for its AI/Telegram labels.
  const chip = status === 'active'
    ? { variant: 'status' as const, status: 'fine' as const, label: t('actief', lang) }
    : status === 'blocked'
    ? { variant: 'status' as const, status: 'over' as const, label: tr('Geblokkeerd', lang) }
    : { variant: 'default' as const, label: tr('Voorgesteld', lang) };

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size.row, paddingVertical: 8, width: '100%' }}>
      <Avatar initials={initials} categoryKey={categoryKey} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight="500" numberOfLines={1}>{name}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }} numberOfLines={1}>{sub}</Txt>
      </View>
      <Chip sm {...chip} />
    </View>
  );
}
