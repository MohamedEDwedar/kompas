import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Txt } from '../primitives/Txt';
import { Button } from '../Button';
import { List } from '../List';
import { ListRow } from '../ListRow';
import { useSheetSticky } from '../Sheet';
import { KIND_ROWS } from '../shareKinds';
import { getDb } from '@/data/db';
import { categoryColor, useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { pendingByKind, useSharing } from '@/hooks/useSharing';
import { qk } from '@/hooks/queryKeys';
import { changesCount, changesFor, youLeft } from '@/i18n/compose';
import { log } from '@/lib/log';
import { t, tr } from '@/i18n';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/ShareSend: the share-file carrier. One encrypted file holds the
// shared state; Send file hands it to the system share sheet. The rows count what is waiting, by type; the file carries
// everything shared either way, so Send file never waits for a change.
const DEMO_ROWS = [
  { kind: 'list', sub: '5 items added · 2 ticked' },
  { kind: 'wish', sub: '1 new wish' },
  { kind: 'purchase', sub: '1 new purchase' },
] as const;

export function ShareSend({ leaving }: { leaving?: string } = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const { model, sendChanges, finishLeave } = useSharing();
  const pending = useQuery({ queryKey: [qk.sharing, 'send'], enabled: !demo, queryFn: () => pendingByKind(getDb()) }).data;
  const others = model?.members.filter((m) => !m.isMe) ?? [];
  const who = others.length === 1 ? others[0].name : tr('the others', lang);
  const rows = demo
    ? DEMO_ROWS.map((r) => ({ ...r, sub: tr(r.sub, lang) }))
    : KIND_ROWS.filter((r) => pending?.[r.kind]).map((r) => ({ kind: r.kind, sub: changesCount(pending![r.kind]!, lang) }));
  const total = Object.values(pending ?? {}).reduce((a, n) => a + (n ?? 0), 0);

  async function onSend() {
    try {
      if (demo) { closeSheet(); return showToast(t('file-ready-choose-an-app', lang)); }
      const sent = await sendChanges.mutateAsync();
      closeSheet();
      if (!sent) return showToast(tr("Couldn't make the file. Try again.", lang));
      // Leaving: the wipe deletes the queue, so it comes only after the file is out.
      if (leaving) { await finishLeave.mutateAsync(); showToast(youLeft(leaving, lang)); }
    } catch (e) {
      log.warn('share: send failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(tr("Couldn't make the file. Try again.", lang));
    }
  }

  useSheetSticky(<Button label={t('send-file', lang)} variant="primary" icon="send" onPress={() => { void onSend(); }} />);

  return (
    <>
      <Txt style="title">{t('send-changes', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>
        {demo ? t('12-changes-for-sara-since-yesterday-21-14', lang) : leaving ? tr('Send the file so the others get the new key.', lang) : total > 0 ? changesFor(total, who, lang) : t('nothing-new', lang)}
      </Txt>
      <View style={{ marginTop: 8 }}>
        <List>
          {rows.map((r) => {
            const k = KIND_ROWS.find((x) => x.kind === r.kind)!;
            return <ListRow key={r.kind} two title={tr(k.label, lang)} sub={r.sub} tile={{ icon: k.icon, color: categoryColor(k.hue) }} />;
          })}
        </List>
      </View>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{tr('The file is encrypted. Whoever carries it cannot read it.', lang)}</Txt>
    </>
  );
}
