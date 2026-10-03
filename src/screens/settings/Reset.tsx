import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Button } from '@/components/Button';
import type { IconName } from '@/components/icons.gen';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useActionToast } from '@/hooks/useActionToast';
import { invalidateAll } from '@/hooks/queryKeys';
import { getDb } from '@/data/db';
import { resetArea, resetEverything, RESET_AREAS, type ResetArea } from '@/services/reset';
import { log } from '@/lib/log';
import { t } from '@/i18n';

// prototype/parts/4-insights-settings.html Screen/SettingsReset: one row per area (tile, name, what goes), each asking first.
const AREA: Record<ResetArea, { label: string; sub: string; title: string; icon: IconName; category: string }> = {
  transactions: { label: 'transactions', sub: 'imported-and-bank-rows-with-their-categories', title: 'reset-transactions', icon: 'tx', category: 'boodschappen' },
  banks: { label: 'banks-accounts', sub: 'connections-accounts-and-their-transactions', title: 'reset-banks-accounts', icon: 'bank', category: 'inkomen' },
  shops: { label: 'shops', sub: 'shop-names-merges-and-what-kompas-learned', title: 'reset-shops', icon: 'store', category: 'kleding' },
  plan: { label: 'plan', sub: 'fixed-costs-income-budgets-goals-contracts-and-w', title: 'reset-plan', icon: 'plan', category: 'wonen' },
  receipts: { label: 'receipts', sub: 'receipts-their-items-and-photos', title: 'reset-receipts', icon: 'receipt', category: 'uiteten' },
  mail: { label: 'e-mail-2', sub: 'mailboxes-senders-and-orders-and-to-dos-from-mai', title: 'reset-e-mail', icon: 'inbox', category: 'abonnementen' },
};

export function Reset() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const openDialog = useOverlay((s) => s.openDialog);
  const closeDialog = useOverlay((s) => s.closeDialog);
  const showToast = useOverlay((s) => s.showToast);
  const actionToast = useActionToast();
  const client = useQueryClient();

  // The demo keeps its data (the prototype only toasts); outside demo the area goes and every screen reloads.
  async function reset(area: ResetArea | 'all') {
    if (demo) return actionToast(t('reset-done', lang));
    try {
      if (area === 'all') await resetEverything(getDb());
      else await resetArea(getDb(), area);
      await invalidateAll(client);
      showToast(t('reset-done', lang));
      if (area === 'all') router.replace('/');
    } catch (e) {
      log.error('reset failed', { area, error: String(e) });
      showToast(t('couldn-t-save-try-again', lang));
    }
  }
  const confirm = (area: ResetArea | 'all') =>
    openDialog('reset', {
      title: t(area === 'all' ? 'reset-everything-2' : AREA[area].title, lang),
      body: t(area === 'all' ? 'all-data-on-this-phone-is-removed-and-kompas-sta' : 'they-are-removed-from-this-phone-and-can-t-be-br', lang),
      actions: [
        { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
        { label: t('reset', lang), variant: 'danger', onPress: () => { closeDialog(); void reset(area); } },
      ],
    });

  return (
    <View testID="screen-settings-reset" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('settings', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('reset-data', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('start-over-with-a-clean-slate-a-backup-keeps-a-c', lang)}</Txt>
        <View style={{ marginTop: 16 }}>
          <List card>
            {RESET_AREAS.map((a) => (
              <ListRow key={a} two title={t(AREA[a].label, lang)} sub={t(AREA[a].sub, lang)} tile={{ icon: AREA[a].icon, color: categoryColor(AREA[a].category) }} chevron onPress={() => confirm(a)} />
            ))}
          </List>
        </View>
        <Button label={t('reset-everything', lang)} variant="secondary" color={color.over} style={{ marginTop: 24 }} onPress={() => confirm('all')} />
      </ScrollView>
    </View>
  );
}
