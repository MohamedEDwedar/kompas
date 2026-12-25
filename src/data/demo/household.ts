import { t } from '@/i18n';
import { owesYouAmount } from '@/i18n/compose';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { sourceCents } from '@/lib/money';
import type { BalanceEntry, BalanceView } from '@/sharing/settle';
import type { Lang } from '@/state/session';
import type { PlannedPayment } from '../repos/settleRows';

// The demo household's money (Clarity C8, prototype/parts/7b-extra-js.html): Mohamed is this phone, Sara the partner, payday 24, and Sara owes € 86,40.

/** Sara's € 500 a month, found as income before there was a household (?state=sharedQuestion on Today, ?state=inplan on Plan → Shared). */
export const DEMO_ASKED: PlannedPayment = { kind: 'income', id: 0, label: 'S. Jansen', amountCents: 50000, cadence: 'monthly', members: [{ id: 'sara', name: 'Sara' }] };

const SARA_OWES = 8640;
const bought = (shareId: string, label: string, day: string, amountCents: number, mine: number, at: string): BalanceEntry => ({
  kind: 'purchase', shareId, label, payerId: 'sara', amountCents, shares: { me: mine, sara: amountCents - mine }, day, at, counts: day,
});
const fixed = (n: number, label: string, categoryKey: string, fullCents: number, yourShareCents: number, ratio: string) => ({ commitmentId: n, shareId: `f${n}`, label, categoryKey, payerId: 'me', fullCents, yourShareCents, ratio });

/** Plan → Shared's frames (`?state=`), and those of Today with a household (`shared…`). */
export function demoBalance(state: string | null): BalanceView {
  const owe = state === 'owe' || state === 'sharedOwe', even = state === 'even' || state === 'sharedEven', empty = state === 'empty', group = state === 'group';
  const member = (id: string, name: string, color: string, splitIncomeCents: number | null) => ({ id, name, color, removedAt: null, splitIncomeCents });
  const cents = even ? 0 : owe ? -SARA_OWES : SARA_OWES;
  const rows = group ? [{ memberId: 'sara', name: 'Sara', cents: SARA_OWES }, { memberId: 'cas', name: 'Cas', cents: -5640 }] : [{ memberId: 'sara', name: 'Sara', cents }];
  const balanceCents = rows.reduce((a, r) => a + r.cents, 0);
  const cameIn = { memberId: 'sara', day: '2026-09-03', transactionId: 1, from: 'S. Jansen' };
  return {
    me: 'me', members: [member('me', 'Mohamed', 'brand', 285000), member('sara', 'Sara', 'vers', 263100), ...(group ? [member('cas', 'Cas', CATEGORY_KEY.savings, null)] : [])],
    rows, balanceCents, netted: group, nets: { me: balanceCents, ...Object.fromEntries(rows.map((r) => [r.memberId, -r.cents])) },
    yourShareCents: 66820, periodTotalCents: 128455, period: { start: '2026-08-24', end: '2026-09-23' },
    entries: empty ? [] : [bought('p1', 'Albert Heijn', '2026-09-12', 6742, 3371, '2026-09-12T10:40:00.000Z'), bought('p2', 'Kruidvat', '2026-09-07', 1847, 924, '2026-09-07T15:05:00.000Z')], late: [],
    fixed: empty ? [] : [fixed(1, 'Rent', CATEGORY_KEY.housing, 99000, 49500, '50 / 50'), fixed(2, 'Energy', CATEGORY_KEY.insurance, 11800, 5900, '50 / 50'), fixed(3, 'Internet & TV', CATEGORY_KEY.subscriptions, 5495, 2857, '52 / 48')],
    settled: empty ? [] : [{ shareId: 's1', fromId: owe ? 'me' : 'sara', toId: owe ? 'sara' : 'me', amountCents: 4500, day: '2026-09-02', transactionId: 1, name: 'Sara', outgoing: owe }],
    sinceDay: empty ? null : '2026-09-01', purchaseCount: 3,
    proposals: state === 'proposal' ? [{ ...cameIn, amountCents: SARA_OWES, keeps: true }] : state === 'proposalOther' ? [{ ...cameIn, amountCents: 10000 }] : [],
  };
}

const owes = (cents: number, lang: Lang) => owesYouAmount('Sara', sourceCents(cents), lang);
/** What the demo's Inbox says after an answer in the frames inbox-settled and inbox-share-ended, by the row's kind; null: nothing. */
export const DEMO_ANSWERS: Record<string, (yes: boolean, lang: Lang) => string | null> = {
  settle_question: (yes, lang) => (yes ? t('you-re-even', lang) : owes(SARA_OWES, lang)),
  settle_recorded: (_yes, lang) => owes(SARA_OWES + 4500, lang),
  share_again_question: (yes, lang) => (yes ? t('saved', lang) : null),
  share_end_question: (yes, lang) => t(yes ? 'sharing-stopped' : 'saved', lang),
  share_twice_question: (yes, lang) => (yes ? t('saved', lang) : null),
};
