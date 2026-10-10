import { t } from '@/i18n';
import { photoReceipts, lastSyncReceipts, mailOrders } from '@/i18n/compose';
import { useSettingsSnapshot, type SettingsSnapshot } from '../useSettingsData';
import { amsterdamDay, formatDay, formatTime } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { receiptSourcesModel, type ReceiptSourceRow } from '@/data/demo/receiptSources';
import { descriptors, descriptorOf } from '@/integrations/receipts/registry';

// ---------------------------------------------------------------------------------------------
// Receipts (prototype/parts/4-insights-settings.html:174-188, Screen/SettingsReceipts)
// ---------------------------------------------------------------------------------------------
export { receiptSourcesModel, type ReceiptSourceRow };
// Real data (closeout B): no store login is stored before Phase 7/9 and no mailbox before 6c, so Lidl Plus
// and Albert Heijn read "niet ingelogd" (their login flows arrive with those phases), Jumbo keeps the
// prototype's own not-logged-in row, the photo path counts this period's photo receipts, and e-mail shows
// what it would read, without a count or a "verbonden" chip.
export function realReceiptSourcesModel(snap: SettingsSnapshot, lang: Lang, now: Date): ReceiptSourceRow[] {
  // Phase 7: a logged-in store shows its last sync (a time today, else the day) and this period's receipts; a
  // failing one the "fout" chip. Jumbo (Phase 9) logged out keeps the prototype's "alleen online bestellingen".
  const store = (source: string, name: string): ReceiptSourceRow => {
    const s = snap.receiptSources[source];
    if (!s || s.status === 'not_logged_in') return { name, sub: t(descriptorOf(source)?.signedOutSub ?? 'not-signed-in', lang), action: { label: t('sign-in', lang), kind: 'login' }, source };
    const when = !s.lastSync ? '—' : amsterdamDay(new Date(s.lastSync)) === amsterdamDay(now) ? formatTime(s.lastSync, lang) : formatDay(amsterdamDay(new Date(s.lastSync)), 'en');
    return {
      name, status: s.status === 'error' ? t('error', lang) : t('signed-in', lang), tone: s.status === 'error' ? 'tight' : 'fine',
      sub: lastSyncReceipts(when, s.receipts, lang), action: { label: t('sign-out', lang), kind: 'logout' }, source,
    };
  };
  const mail = snap.receiptSources.mail;
  return [
    ...descriptors().filter((d) => d.kind === 'store').map((d) => store(d.id, d.name)),
    { name: t('photo', lang), status: t('always-on', lang), sub: photoReceipts(snap.photoReceipts, lang) },
    mail.connected
      ? { name: t('e-mail-2', lang), status: t('connected', lang), tone: 'fine', sub: mailOrders(mail.orders, lang), action: { label: t('manage', lang), kind: 'manage' } }
      : { name: t('e-mail-2', lang), sub: t('receipts-from-approved-senders', lang), action: { label: t('manage', lang), kind: 'manage' } },
  ];
}
export function useReceiptSources(): ReceiptSourceRow[] | undefined {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const snap = useSettingsSnapshot();
  const now = useClock();
  return demo ? receiptSourcesModel(lang) : snap && realReceiptSourcesModel(snap, lang, now);
}
