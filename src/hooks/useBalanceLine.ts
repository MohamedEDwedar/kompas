import { useSession, type Lang } from '@/state/session';
import type { BalanceView } from '@/sharing/settle';
import { owesYouAmount, thenOwesYou, thenYouOwe, youOweAmount } from '@/i18n/compose';
import { sourceCents } from '@/lib/money';
import { t, trStored } from '@/i18n';
import { useBalance } from './useBalance';

// Who owes whom, as one line: on Today, on the Plan hub, in Settings → Household and at the start of the dialogs that end a household on this phone.
// It is made from the same read as Plan → Shared, so the two cannot differ.

/** More than one pair to settle (a netted household, or a member who left and still owes next to an active one): nothing can name just one. */
export const isListed = (v: BalanceView): boolean => v.netted || v.rows.filter((r) => r.cents !== 0).length > 1;
/** Before the first shared cost, and before anything was settled up. */
export const nothingShared = (v: BalanceView): boolean => !v.fixed.length && v.sinceDay == null && !v.settled.length;

const sentence = (r: { name: string; cents: number }, lang: Lang): string => (r.cents > 0 ? owesYouAmount : youOweAmount)(trStored(r.name, lang), sourceCents(Math.abs(r.cents)), lang);

export type BalanceLineModel =
  | { kind: 'owed' | 'owe' | 'even'; text: string }
  /** Several pairs: `text` is only "Net balance"; whoever shows it shows `cents` too. */
  | { kind: 'net'; text: string; cents: number };

/** Null without a household, and in one where nothing was shared or settled up. */
export function balanceLineModel(v: BalanceView | null | undefined, lang: Lang): BalanceLineModel | null {
  if (!v || nothingShared(v)) return null;
  const open = v.rows.filter((r) => r.cents !== 0);
  if (!open.length) return { kind: 'even', text: t('you-re-even', lang) };
  if (isListed(v)) return { kind: 'net', text: t('net-balance', lang), cents: v.balanceCents };
  return { kind: open[0].cents > 0 ? 'owed' : 'owe', text: sentence(open[0], lang) };
}

type Rows = { rows: readonly { name: string; cents: number }[] };
/** One sentence for each member with a balance; none when square. */
export const balanceSentences = (v: Rows | null | undefined, lang: Lang): string[] => (v?.rows ?? []).filter((r) => r.cents !== 0).map((r) => sentence(r, lang));
/** The balance as the message after an answer: "Sara owes you € 86,40", "You're even". */
export const balanceText = (v: Rows | null | undefined, lang: Lang): string => balanceSentences(v, lang).join('\n') || t('you-re-even', lang);

/** What a dialog or a sheet says that the balance becomes, a line for each member with one: "Then Sara owes you € 52,69". */
export function thenBalance(v: Rows | null | undefined, lang: Lang): string | undefined {
  if (!v) return undefined;
  const open = v.rows.filter((r) => r.cents !== 0);
  return open.length ? open.map((r) => (r.cents > 0 ? thenOwesYou : thenYouOwe)(trStored(r.name, lang), sourceCents(Math.abs(r.cents)), lang)).join('\n') : t('then-you-re-even', lang);
}

export function useBalanceLine(): { line: BalanceLineModel | null; others: { name: string; hue: string }[]; noHousehold: boolean } {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const { data } = useBalance();
  const others = (data?.members ?? []).filter((m) => m.id !== data!.me && !m.removedAt).map((m) => ({ name: m.name, hue: m.color }));
  return { line: balanceLineModel(data, lang), others, noHousehold: demo ? state === 'setup' : data === null }; // the demo's first run comes before its household
}
