import { sql } from 'drizzle-orm';
import { BALANCE_MAX_DAYS, EARLY_DAYS, UNSEEN_DAYS, type AffordAccount, type AffordFacts, type AffordSplit } from '@/engine/afford';
import type { CommitmentRow } from '@/engine/budget';
import { incomeMonthlyCents } from '@/engine/income';
import { paidWindowDays } from '@/engine/paidWindow';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import type { Db } from '../db';
import { applyShares, parseSplitData, SPLIT_JSON, type SplitData } from '@/sharing/yourShare';
import { deriveStatus } from './bankConnections';
import { savedCentsOf } from './goals';
import { loadPayments, moneyNow } from './payments';

/** The longest period in days: a month, and a salary that is up to 3 days early. */
const LONGEST_PERIOD = 34;
/** How far back a debit can have paid a cost typed by hand (engine/afford.ts): the bank can be known up to a week ago, its day a few days before that, and the window of a yearly one. */
const LOOSE_DAYS = BALANCE_MAX_DAYS + UNSEEN_DAYS + paidWindowDays('yearly');

type WholeCost = Pick<CommitmentRow, 'id' | 'amountCents' | 'cadence' | 'dueDay' | 'dueMonth' | 'reserveCents'>;
/** The household's shares for any period. `rows` have those of this one, `whole` the shared costs of this phone without them. */
function sharedCosts(rows: readonly CommitmentRow[], whole: readonly WholeCost[], sp: SplitData | null): AffordFacts['sharedIn'] {
  if (!sp) return null;
  const own = rows.flatMap((c) => (c.id < 0 ? [] : [{ ...c, ...whole.find((w) => w.id === c.id) }]));
  return (cycle) => {
    const { commitments } = applyShares(own, sp.lines, sp.members, sp.me, cycle, {});
    const others = new Map(sp.lines.flatMap((l) => {
      if (l.payerId !== sp.me || l.attachedId == null || l.since > cycle.end || (l.until != null && l.until <= cycle.start)) return [];
      const cents = l.amountCents - (commitments.find((c) => c.id === l.attachedId)?.amountCents ?? l.amountCents);
      return cents > 0 ? [[l.attachedId, cents] as const] : [];
    }));
    return { commitments, others };
  };
}

/**
 * What "Can I afford it?" is worked out from: Due's own read and one statement more. Of the household's bank only what an account is called is in it, for the sheet.
 * One read serves every day and every amount (affordView, affordAnswer).
 */
export async function loadAffordFacts(db: Db, now: Date): Promise<AffordFacts> {
  const today = amsterdamDay(now);
  const me = sql`(select my_member_id from share_household limit 1)`;
  const [loaded, [row]] = await Promise.all([
    loadPayments(db, now, 0),
    db.values<(string | null)[]>(sql`select
      (select json_object('manualBalanceCents', g.manual_balance_cents, 'accountConnectionId', a.connection_id, 'accountBalanceCents', a.balance_cents) from goals g left join accounts a on a.id = g.savings_account_id where g.is_buffer = 1 and g.active = 1 limit 1),
      (select json_group_array(json_object('name', coalesce(b.aspsp_name, a.name), 'status', b.status, 'validUntil', b.valid_until, 'hasBalance', a.balance_cents is not null, 'balanceDay', a.balance_as_of,
          'lastRow', (select t.booking_date from transactions t where t.account_id = a.id and t.booking_date <= ${today} and t.source <> 'manual' order by t.booking_date desc limit 1),
          'rows', json((select json_group_array(json_object('day', day, 'cents', cents)) from (select t.booking_date as day, sum(t.amount_cents) as cents from transactions t
            where t.account_id = a.id and t.booking_date > substr(a.balance_as_of, 1, 10) and t.booking_date <= ${today} and t.source <> 'manual' group by t.booking_date)))))
        from accounts a left join bank_connections b on b.id = a.connection_id where a.in_budget = 1),
      ${me},
      (select json_group_array(json_object('id', id, 'splitIncomeCents', split_income_cents)) from (select id, split_income_cents from share_members where removed_at is null order by joined_at, id)),
      ${SPLIT_JSON},
      (select json_group_array(json_object('day', t.booking_date, 'cents', -t.amount_cents)) from transactions t where t.booking_date >= ${addDays(today, -LOOSE_DAYS)} and t.booking_date <= ${today} and t.commitment_id is null and t.amount_cents < 0
        and exists (select 1 from commitments c where c.active = 1 and abs(-t.amount_cents - c.amount_cents) * 50 <= c.amount_cents)),
      (select json_group_array(json_object('id', id, 'amountCents', amount_cents, 'cadence', cadence, 'dueDay', due_day, 'dueMonth', due_month, 'reserveCents', reserve_cents)) from commitments
        where active = 1 and id in (select attached_id from share_splits where kind = 'commitment')),
      (select json_group_array(json_object('incomeId', t.income_source_id, 'day', t.booking_date)) from income_sources s join transactions t on t.income_source_id = s.id
        where s.active = 1 and t.booking_date >= ${addDays(today, -LONGEST_PERIOD - EARLY_DAYS)} and t.booking_date <= ${today} and t.amount_cents > 0 and t.amount_cents * 2 >= s.amount_cents)`),
  ]);
  const [buffer, accounts, myId, members, splits, loose, whole, credits] = row as unknown as (string | null)[];
  const list = <T,>(json: string | null): T[] => (json ? (JSON.parse(json) as T[]) : []);
  const { cycle, payday, salaryDates, inputs, debitDays, facts } = loaded;

  // Splitting by income starts from the owner's own figure, else from the main income, as the split sheet does.
  const main = inputs.incomes.find((i) => i.isPrimary);
  const mine = main ? incomeMonthlyCents(main.cadence, main.amountCents) || null : null;
  const here = list<AffordSplit['members'][number]>(members).map((m) => (m.id === myId ? { ...m, splitIncomeCents: m.splitIncomeCents ?? mine } : m));

  return {
    today, payday, cycle, salaryDates, inputs, liabilities: facts, debitDays, ...moneyNow(loaded),
    buffer: buffer ? { balanceCents: savedCentsOf({ isBuffer: 1, ...(JSON.parse(buffer) as { manualBalanceCents: number | null; accountConnectionId: number | null; accountBalanceCents: number | null }) }) } : null,
    accounts: list<Omit<AffordAccount, 'bank' | 'hasBalance'> & { status: string | null; validUntil: string; hasBalance: number }>(accounts)
      .map(({ status, validUntil, ...a }) => ({ ...a, bank: status == null ? 'none' : ['expired', 'revoked'].includes(deriveStatus({ status, validUntil }, now)) ? 'ended' : 'live', hasBalance: !!a.hasBalance, balanceDay: a.balanceDay == null || a.balanceDay.length === 10 ? a.balanceDay : amsterdamDay(new Date(a.balanceDay)) })), // a statement has a day, a bank an instant
    split: myId && here.length > 1 ? { me: myId, members: here } : null,
    looseDebits: list(loose), sharedIn: sharedCosts(inputs.commitments, list(whole), parseSplitData(splits)), credits: list(credits),
  };
}
