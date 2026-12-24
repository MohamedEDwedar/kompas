import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { categoryColor } from '@/lib/theme';
import { brand } from './brand';
import { t } from '@/i18n';
import { bankDisconnected, connectionsCount, consentUntil, mailboxSummary, photoReceiptsThisPeriod, receiptSourcesState, transactionsCount } from '@/i18n/compose';
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { countNeedsReview } from '@/data/repos/transactions';
import { qk } from '../queryKeys';
import { descriptors } from '@/integrations/receipts/registry';
import { useSettingsSnapshot, type SettingsSnapshot } from '../useSettingsData';
import { useSession, type Lang } from '@/state/session';
import { lastUpdateLine } from '../lastUpdate';
import { worstStatus, type SourceStatus } from '@/services/status/sourceStatus';
import { DEMO_SOURCE_STATUSES } from '@/data/demo/sourceStatus';
import { useClock } from '@/lib/clock';
import { demoNow } from '@/data/demo/states';
import type { IconName } from '@/components/icons.gen';

export interface SourceRow { key: 'bank' | 'import' | 'shops' | 'email' | 'scan'; label: string; chip?: 'connected' | 'sign-in'; sub: string; tile: { icon: IconName; color: string }; route: string; renew?: NonNullable<SourceStatus['renew']> }
export interface NotPlaced { label: string; count: string; route: string }

const KIND_OF: Partial<Record<SourceRow['key'], SourceStatus['kind']>> = { bank: 'bank', shops: 'shop', email: 'mail' };
// Each kind row speaks of its worst source. A healthy one keeps its row, unless it never updated.
function withStatus(row: SourceRow, all: SourceStatus[], now: Date, lang: Lang): SourceRow {
  const s = worstStatus(all.filter((x) => x.kind === KIND_OF[row.key]));
  if (!s || (!s.problem && s.lastUpdateAt)) return row;
  if (!s.problem) return { ...row, sub: t('not-updated-yet', lang) };
  const plain = { ...row, chip: undefined };
  if (s.problem === 'consent-soon' && s.consentEnd && s.renew) return { ...plain, sub: consentUntil(s.consentEnd, lang), renew: s.renew };
  if (s.problem === 'expired' && s.renew) return { ...plain, sub: bankDisconnected(s.name, lang), renew: s.renew };
  const sub = lastUpdateLine(s.lastUpdateAt, now, lang).text;
  if (s.problem === 'login') return { ...plain, chip: 'sign-in', sub };
  // Failing or stale: not disconnected, so no Reconnect; a failing bank's row opens that bank.
  return { ...plain, sub, ...(s.problem === 'failing' && s.kind === 'bank' && { route: s.route }) };
}

// Settings → Sources (prototype frame settings-sources, Clarity C2): every input in one place, each with its state. Real data
// shows the "connected" chip only for a connected source (no "not set up" chip, as the prototype); the sub lines reuse the old
// hub rows' values. "Last update" and "what it brought" belong to C9 and C10, which own that data.
export function sourceRows({ demo, lang, state, now, real }: { demo: boolean; lang: Lang; state?: string | null; now?: Date; real?: { snap?: SettingsSnapshot; needsReview?: number } }): { rows: SourceRow[]; notPlaced: NotPlaced[] } {
  const tiles = {
    bank: { icon: 'bank' as const, color: brand() }, import: { icon: 'upload' as const, color: categoryColor(CATEGORY_KEY.housing) },
    shops: { icon: 'receipt' as const, color: categoryColor(CATEGORY_KEY.eatingOut) }, email: { icon: 'inbox' as const, color: categoryColor(CATEGORY_KEY.outstanding) },
    scan: { icon: 'camera' as const, color: categoryColor('vers') },
  };
  const review = '/money/transactions?review=1';
  if (demo) {
    const rows: SourceRow[] = [
        { key: 'bank', label: t('bank', lang), chip: 'connected', sub: t('updated-yesterday-142-transactions', lang), tile: tiles.bank, route: '/settings/sources/banks' },
        { key: 'import', label: t('statement-import', lang), sub: t('last-file-12-sep-421-transactions', lang), tile: tiles.import, route: '/settings/sources/import' },
        { key: 'shops', label: t('shop-apps', lang), chip: 'connected', sub: t('lidl-ah-38-receipts-this-period', lang), tile: tiles.shops, route: '/settings/sources/shops' },
        { key: 'email', label: t('e-mail-2', lang), chip: 'connected', sub: t('gmail-12-senders-4-receipts-this-period', lang), tile: tiles.email, route: '/settings/sources/email' },
        { key: 'scan', label: t('scan', lang), sub: t('3-receipts-this-period', lang), tile: tiles.scan, route: '/scan' },
    ];
    // ?state=status: the frame with problems (the demo's own clock).
    const at = now ?? demoNow('status');
    return {
      rows: state === 'status' ? rows.map((r) => withStatus(r, DEMO_SOURCE_STATUSES, at, lang)) : rows,
      notPlaced: [{ label: t('no-category-yet', lang), count: t('4-transactions', lang), route: review }],
    };
  }
  // Not demo: always the real rows. Until the snapshot loads the subs are blank and there is no chip (as the Settings hub);
  // the needs-review count is optional, the "No category yet" row just waits for it.
  const s = real?.snap;
  const stores = descriptors().filter((d) => d.kind === 'store');
  const mail = s?.receiptSources.mail;
  const nothing = t('nothing-yet', lang);
  const rows: SourceRow[] = [
      { key: 'bank', label: t('bank', lang), chip: s?.connections.length ? 'connected' : undefined, sub: s ? (s.connections.length ? connectionsCount(s.connections.length, lang) : nothing) : '', tile: tiles.bank, route: '/settings/sources/banks' },
      { key: 'import', label: t('statement-import', lang), sub: '', tile: tiles.import, route: '/settings/sources/import' },
      { key: 'shops', label: t('shop-apps', lang), chip: s && stores.some((d) => !!s.receiptSources[d.id]) ? 'connected' : undefined, sub: s ? receiptSourcesState(stores.map((d) => ({ label: d.shortName, on: !!s.receiptSources[d.id] })), lang) : '', tile: tiles.shops, route: '/settings/sources/shops' },
      { key: 'email', label: t('e-mail-2', lang), chip: mail?.connected ? 'connected' : undefined, sub: mail ? (mail.connected ? mailboxSummary(mail.providers, mail.senders, lang) : nothing) : '', tile: tiles.email, route: '/settings/sources/email' },
      { key: 'scan', label: t('scan', lang), sub: s ? photoReceiptsThisPeriod(s.photoReceipts, lang) : '', tile: tiles.scan, route: '/scan' },
  ];
  const at = now ?? s?.readAt;
  return {
    rows: s && at ? rows.map((r) => withStatus(r, s.sources ?? [], at, lang)) : rows,
    notPlaced: real?.needsReview && real.needsReview > 0 ? [{ label: t('no-category-yet', lang), count: transactionsCount(real.needsReview, lang), route: review }] : [],
  };
}

/** The "No category yet" count: the review list's own filter, read on the Sources screen only (every transaction or review write refreshes it). Not read in demo. */
export function useNeedsReviewCount(): number | undefined {
  const demo = useSession((s) => s.demo);
  const q = useQuery({ queryKey: [qk.sourcesReview, demo], enabled: !demo, queryFn: () => countNeedsReview(getDb()) });
  return demo ? undefined : q.data;
}

export function useSources() {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const now = useClock();
  const snap = useSettingsSnapshot();
  const needsReview = useNeedsReviewCount();
  return sourceRows({ demo, lang, state, now, real: { snap, needsReview } });
}
