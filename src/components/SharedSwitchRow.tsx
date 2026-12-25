import { View } from 'react-native';
import { Card } from './Card';
import { List } from './List';
import { ListRow } from './ListRow';
import { Switch } from './Switch';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';
import { sourceCents } from '@/lib/money';
import { useSession, type Lang } from '@/state/session';
import { useSharedSwitch } from '@/hooks/useSharedSwitch';
import type { NotShareable, ShareTarget } from '@/sharing/shareTarget';
import { partnerSees, theirListsComeToo, yourShareLine } from '@/i18n/compose';
import { t, tr } from '@/i18n';

/** What stands where the switch would be. Most reasons say themselves (a credit, a transfer of your own): then nothing does. */
export const instead = (why: NotShareable, lang: Lang): [string, string] | null =>
  (why === 'joint' ? [tr('Paid from the joint account', lang), tr('Nobody owes anything for this.', lang)] : null);

// prototype/parts/7b-extra-js.html SharedSwitchRow and PartnerSees (Clarity C8), the one switch of a payment, a receipt, a fixed cost and a list. On: your part and the ratio, and "Change the
// split"; under the card what the others get to see. Off: "Only you see this". Without a household it is not there. `label`: what the page calls the thing.
export function SharedSwitchRow({ target, label, marginTop = 16 }: { target: ShareTarget; label: string; marginTop?: number }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { data: d, toggle, changeSplit } = useSharedSwitch(target, label);
  if (!d) return null;
  if ('why' in d) {
    const say = instead(d.why, lang);
    return say && <View testID="not-shared" style={{ marginTop }}><Card><ListRow two wrap title={say[0]} sub={say[1]} /></Card></View>;
  }
  const sub = !d.on ? t('only-you-see-this', lang) : d.share ? yourShareLine(sourceCents(d.share.cents), d.share.ratio, lang) : partnerSees(d.sees, d.others, lang);
  const under = d.on ? (d.sees === 'list' ? null : partnerSees(d.sees, d.others, lang)) : d.comesToo ? theirListsComeToo(d.comesToo, lang) : null;
  return (
    <View testID="shared-switch" style={{ marginTop }}>
      <List card>
        <Switch value={d.on} onChange={toggle} label={t('shared', lang)} hint={sub} tall={d.sees !== 'list'} sub={<Txt style="small" color={color['ink-2']}>{sub}</Txt>} />
        {changeSplit && <ListRow title={t('change-the-split', lang)} chevron onPress={changeSplit} />}
      </List>
      {under && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>{under}</Txt>}
    </View>
  );
}
