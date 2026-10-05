import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Txt } from '../primitives/Txt';
import { LtrText } from '../primitives/LtrText';
import { Banner } from '../Banner';
import { Button } from '../Button';
import { ListRow } from '../ListRow';
import { useSheetSticky } from '../Sheet';
import type { IconName } from '../icons.gen';
import { getDb } from '@/data/db';
import { invalidateAll } from '@/hooks/queryKeys';
import { getClock } from '@/lib/clock';
import { categoryColor, useTheme } from '@/lib/theme';
import { log } from '@/lib/log';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { t, tr } from '@/i18n';
import { askToSend, changesFrom, itemCount } from '@/i18n/compose';
import { importFile, type ImportArea } from '@/sharing/carriers/registry';

type Area = ImportArea;
// prototype/parts/5c-shopping-sharing-sheets.html Sheet/ShareImport and Sheet/ShareImport-Error: the rows' icon, hue and name per area.
const AREAS: Record<Area, { icon: IconName; hue: string; label: string }> = {
  list: { icon: 'list', hue: CATEGORY_KEY.delivery, label: 'shopping-lists' },
  wish: { icon: 'bookmark', hue: CATEGORY_KEY.coffee, label: 'wishes' },
  purchase: { icon: 'receipt', hue: 'vers', label: 'purchases' },
  goal: { icon: 'coins', hue: CATEGORY_KEY.savings, label: 'savings-goals' },
  task: { icon: 'todo', hue: CATEGORY_KEY.other, label: 'to-do' },
  split: { icon: 'users', hue: CATEGORY_KEY.subscriptions, label: 'shared-costs' },
  settle: { icon: 'check', hue: CATEGORY_KEY.savings, label: 'settle-ups' },
};
// Bare (the visual gate): the prototype's own example.
const DEMO_ROWS: { area: Area; sub?: string; count?: number }[] = [{ area: 'list', sub: '5-items-added-2-ticked' }, { area: 'wish', sub: '1-new-wish' }, { area: 'purchase', sub: '1-new-purchase' }, { area: 'split', count: 2 }, { area: 'settle', count: 3 }];

export function ShareImport({ uri, name = 'Sara', fileName = 'sara-15-sep.kompas', size = 6144, rows }: { uri?: string; name?: string; fileName?: string; size?: number; rows?: { area: Area; count: number }[] }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet, openSheet, showToast: toast } = useOverlay();
  const client = useQueryClient();

  async function apply(sendBack: boolean) {
    closeSheet();
    if (!uri) return toast(t('changes-applied', lang)); // the demo
    try {
      const db = await getDb();
      const r = await importFile(db, uri, getClock()());
      if (r.error) return toast(t('this-file-can-t-be-opened', lang));
      await invalidateAll(client);
      // Apply and send mine back: the Send sheet takes over from here (the frame), no toast in between.
      if (sendBack) openSheet('share-send'); else toast(t('changes-applied', lang));
    } catch (e) {
      log.warn('share: apply failed', { error: e instanceof Error ? e.name : 'error' });
      toast(t('this-file-can-t-be-opened', lang));
    }
  }

  useSheetSticky(
    <View style={{ gap: 8 }}>
      <Button label={t('apply', lang)} variant="primary" onPress={() => { void apply(false); }} />
      <Button label={t('apply-and-send-mine-back', lang)} variant="secondary" onPress={() => { void apply(true); }} />
    </View>,
  );

  return (
    <>
      <Txt style="title">{name ? changesFrom(name, lang) : t('open-a-share-file', lang)}</Txt>
      <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
        <LtrText style="meta" color={color['ink-2']}>{fileName}</LtrText>
        <Txt style="meta" color={color['ink-2']}>{`· ${Math.max(1, Math.round(size / 1024))} KB`}</Txt>
      </View>
      <Banner icon="lock" title={t('made-for-your-household', lang)} sub={t('opened-with-your-household-key-nothing-was-alter', lang)} actions={[]} />
      <View style={{ marginTop: 8 }}>
        {(rows ?? DEMO_ROWS).map((r) => {
          const a = AREAS[r.area];
          const sub = 'sub' in r && r.sub ? t(r.sub, lang) : itemCount(r.count ?? 0, lang);
          return <ListRow key={r.area} two title={t(a.label, lang)} sub={sub} tile={{ icon: a.icon, color: r.area === 'task' ? color['ink-2'] : categoryColor(a.hue) }} />;
        })}
      </View>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('your-own-changes-to-the-same-items-are-kept-wher', lang)}</Txt>
    </>
  );
}

export function ShareImportError({ name = 'Sara' }: { name?: string }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet } = useOverlay();
  useSheetSticky(<Button label={t('close', lang)} variant="secondary" onPress={closeSheet} />);
  return (
    <>
      <Txt style="title">{t('this-file-can-t-be-opened', lang)}</Txt>
      <Banner icon="lock" tone="over" title={t('nothing-was-changed-on-this-phone', lang)} sub={t('the-file-was-made-for-another-household-or-with-', lang)} actions={[]} />
      <View style={{ marginTop: 8 }}>
        {name ? <ListRow two title={askToSend(name, lang)} sub={t('a-file-made-after-you-both-joined-works', lang)} tile={{ icon: 'users', color: color['ink-2'] }} /> : null}
        <ListRow two title={t('still-failing-pair-again', lang)} sub={t('a-new-qr-code-makes-a-new-key-for-everyone', lang)} tile={{ icon: 'qr', color: color['ink-2'] }} />
      </View>
    </>
  );
}
