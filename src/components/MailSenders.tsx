import { useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Chip } from './Chip';
import { List } from './List';
import { SenderRow } from './SenderRow';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useMailSettings } from '@/hooks/useMailSettings';
import { t } from '@/i18n';

// prototype/parts/4-insights-settings.html #s-inbox → E-mail (Oct 2026, owner: mail content lives in the Inbox, not in
// Settings → E-mail): the senders Kompas reads, by status. Active and Blocked show their own list; Proposed opens
// Inbox → E-mail: the senders read, and the link to the proposed ones (added or blocked at /inbox/senders).
export function MailSenders() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, size } = useTheme();
  const mail = useMailSettings();
  const [tab, setTab] = useState<'active' | 'blocked'>('active');
  if (!mail) return null;
  const rows = tab === 'active' ? mail.senders : mail.blocked;
  const none = <View style={{ minHeight: size.row, justifyContent: 'center' }}><Txt style="meta" color={color['ink-2']}>{t('nothing-yet', lang)}</Txt></View>;
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16, marginBottom: 8 }}>
        <Chip variant="filter" pressed={tab === 'active'} label={mail.chips.active} onPress={() => setTab('active')} />
        <Chip variant="filter" label={mail.chips.proposed} onPress={() => router.push('/settings/sources/email/senders')} />
        <Chip variant="filter" pressed={tab === 'blocked'} label={mail.chips.blocked} onPress={() => setTab('blocked')} />
      </View>
      <List card>
        {rows.map((s) => <SenderRow key={s.name} name={s.name} initials={s.initials} categoryKey={s.categoryKey} sub={s.sub} status={tab} />)}
        {tab === 'active' && mail.more
          ? <View style={{ minHeight: size.row, justifyContent: 'center' }}><Txt style="meta" color={color['ink-2']}>{mail.more}</Txt></View>
          : rows.length === 0 ? none : null}
      </List>
    </>
  );
}
