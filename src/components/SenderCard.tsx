import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Avatar } from './Avatar';
import { Button } from './Button';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { useSession } from '@/state/session';
import { t, trStored } from '@/i18n';
import { addSender } from '@/i18n/compose';

// prototype/parts/4b-extra-screens.html:261-262 `.confirm[data-component=SenderCard]`: same `.confirm`
// shell as ConfirmCard, but the head has no amount and no chips row (a mail-detected sender has neither
// a category nor a "seen" count yet — that only exists once it's confirmed and reading orders).
export function SenderCard({ name, initials, avatarKey, meta, onAdd, onBlock }: {
  name: string;
  initials: string;
  avatarKey: string;
  meta: string;
  onAdd: () => void;
  onBlock: () => void;
}) {
  const lang = useSession((s) => s.lang);
  const { color, radius, shadow } = useTheme();
  return (
    <View style={[{ backgroundColor: color.sheet, borderRadius: radius.card, paddingTop: 14, paddingBottom: 14, paddingHorizontal: 16, marginTop: 12, overflow: 'hidden' }, boxShadow(shadow.card)]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Avatar initials={initials} categoryKey={avatarKey} />
        <Txt weight="500" numberOfLines={1} textStyle={{ flexShrink: 1 }}>{addSender(name, lang)}</Txt>
      </View>
      {/* prototype/parts/1-head.html:257 `.confirm .meta` sets no line-height of its own (unlike
          `.t-meta`'s explicit 20px), so it inherits `.phone`'s 24px — same task-6 fix as ConfirmCard.tsx's
          own meta line, needed here too since this card's own longer Dutch meta line wraps to 2 lines. */}
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2, paddingInlineStart: 52, lineHeight: 24 }}>{trStored(meta, lang)}</Txt>
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 12, alignItems: 'center' }}>
        <Button label={t('add', lang)} variant="primary" small onPress={onAdd} />
        <Button label={t('block', lang)} variant="text" small onPress={onBlock} />
      </View>
    </View>
  );
}
