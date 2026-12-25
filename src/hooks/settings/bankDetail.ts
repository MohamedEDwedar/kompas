import { useQuery } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { goals } from '@/data/schema';
import { getSetting } from '@/data/repos/settings';
import { listConnections, type Connection } from '@/data/repos/bankConnections';
import { listUnlinkedAccounts } from '@/data/repos/banks';
import { maskIban as maskStored } from '@/data/repos/accounts';
import { callsToday, type CallLog } from '@/services/sync/throttle';
import { t, trStored } from '@/i18n';
import { expiresInDays, bankRequestsToday, consentValidUntil, importedAccountLine } from '@/i18n/compose';
import { amsterdamDay, consentDay, daysBetween } from '@/lib/dateMath';
import { formatTime, relativeDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { fixture } from '@/data/demo/fixture';
import { qk } from '../queryKeys';
import { FORMATTED } from '@/lib/queryMeta';
import { connectionChip } from './banks';

// ---------------------------------------------------------------------------------------------
// Bank detail (prototype/parts/4-insights-settings.html:154-172, Screen/SettingsBank)
// ---------------------------------------------------------------------------------------------
export interface BankAccountRow {
  name: string; kindLabel: string; ibanMasked: string; updated: string; balanceCents: number; goal?: string; inBudget: boolean;
  // Phase 5 (real): the stored account, for Meetellen.
  id?: number;
}
export interface BankDetail {
  name: string; validUntil: string; consentDays: number; accounts: BankAccountRow[]; requestsToday: string;
  // Phase 5 (real): the connection behind the screen, its bank and status (the demo is always connected).
  connectionId?: number; aspsp?: { name: string; country: string }; status?: { label: string; tone: 'fine' | 'tight' | 'over' };
}

const BANK_PROVIDER: Record<string, string> = { 'demo-abnamro': 'abnamro', 'demo-bunq': 'bunq' };
const BANK_NAME: Record<string, string> = { 'demo-abnamro': 'ABN AMRO', 'demo-bunq': 'bunq' };
const maskIban = (iban: string | null | undefined) => `NL•• •••• ${(iban ?? '').slice(-4)}`;

function bankAccountRow(a: NonNullable<typeof fixture.accounts>[number], lang: Lang): BankAccountRow {
  const savings = a.role === 'savings';
  const goal = fixture.goals?.find((g) => g.savingsAccountId === a.id)?.label;
  return {
    name: savings ? t('savings-account', lang) : t('current-account', lang),
    kindLabel: savings ? t('savings-2', lang) : t('current-2', lang),
    ibanMasked: maskIban(a.iban),
    updated: '14:02', // prototype's own "bijgewerkt 14:02" on every account row (line 164-165)
    balanceCents: a.balanceCents ?? 0,
    goal,
    inBudget: !!a.inBudget,
  };
}

// Only ABN AMRO's detail is authored in the prototype (id 's-settings-bank' is a single hardcoded
// screen); bunq's is extrapolated from data using text the prototype already uses for bunq elsewhere
// (Screen/SettingsBanks' own "verloopt over 3 dagen" row, via the same expiresInDays() composer) rather
// than invented copy (ruling 0) — flagged in the report.
export function bankDetail(id: string, lang: Lang): BankDetail | null {
  const provider = BANK_PROVIDER[id];
  if (!provider) return null;
  const accounts = (fixture.accounts ?? []).filter((a) => a.provider === provider).map((a) => bankAccountRow(a, lang));
  const validUntil = id === 'demo-abnamro' ? t('consent-valid-until-12-mar-2027', lang) : expiresInDays(3, lang);
  return { name: BANK_NAME[id], validUntil, consentDays: id === 'demo-abnamro' ? 180 : 3, accounts, requestsToday: t('bank-requests-today-2-of-4', lang) };
}
// The authored details are the demo's two banks; outside demo nothing links here yet (Phase 5), so an id
// reached by hand is not found rather than showing demo accounts.
export function useBank(id: string): BankDetail | null {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const now = useClock();
  const real = useQuery({
    queryKey: [qk.bankDetail, id, lang], meta: FORMATTED,
    queryFn: async () => {
      const input = await loadRealBank(getDb(), Number(id), now);
      return input ? realBankDetail(input, now, lang) : null;
    },
    enabled: !demo && /^\d+$/.test(id),
  });
  return demo ? bankDetail(id, lang) : real.data ?? null;
}

// Phase 5: one stored connection, the goals its savings accounts carry, and today's bank requests.
export interface RealBankInput { connection: Connection; goals: { savingsAccountId: number | null; label: string }[]; callsToday: number }
export async function loadRealBank(db: Db, id: number, now: Date): Promise<RealBankInput | null> {
  const connection = (await listConnections(db, now)).find((c) => c.id === id);
  if (!connection) return null;
  const goalRows = await db.select({ savingsAccountId: goals.savingsAccountId, label: goals.label }).from(goals);
  const first = connection.accounts[0];
  const log = first ? (await getSetting<CallLog>(db, `bank.calls.${id}.${first.id}`)) ?? {} : {};
  return { connection, goals: goalRows, callsToday: callsToday(log, now) };
}
export function realBankDetail(i: RealBankInput, now: Date, lang: Lang): BankDetail {
  const c = i.connection;
  return {
    name: c.aspspName,
    validUntil: consentValidUntil(c.validUntil, lang),
    consentDays: Math.max(0, daysBetween(amsterdamDay(now), consentDay(c.validUntil))),
    accounts: c.accounts.map((a) => {
      const savings = a.accountKind === 'savings';
      return {
        id: a.id,
        name: a.name || (savings ? t('savings-account', lang) : t('current-account', lang)),
        kindLabel: savings ? t('savings-2', lang) : t('current-2', lang),
        ibanMasked: a.ibanMasked,
        updated: a.balanceAsOf ? formatTime(a.balanceAsOf, lang) : '—',
        balanceCents: a.balanceCents ?? 0,
        goal: i.goals.find((g) => g.savingsAccountId === a.id)?.label,
        inBudget: a.inBudget,
      };
    }),
    requestsToday: bankRequestsToday(i.callsToday, 4, lang),
    connectionId: c.id,
    aspsp: { name: c.aspspName, country: c.aspspCountry },
    status: connectionChip(c, now, lang),
  };
}

// ---------------------------------------------------------------------------------------------
// The accounts without a connection (Screen/SettingsBankImported; C7 C-25): from a statement, or of a bank that was disconnected
// ---------------------------------------------------------------------------------------------
/** `kindLabel`: only of a known savings account. A statement does not say what kind of account it is. */
export interface ImportedAccount { id: number; name: string; kindLabel?: string; line: string; inBudget: boolean }

const importedRow = (a: Awaited<ReturnType<typeof listUnlinkedAccounts>>[number], now: Date, lang: Lang): ImportedAccount => {
  const day = a.balanceAsOf && (a.balanceAsOf.length === 10 ? a.balanceAsOf : amsterdamDay(new Date(a.balanceAsOf))); // a statement has a day, a bank an instant
  return {
    id: a.id, name: trStored(a.name, lang), ...(a.role === 'savings' && { kindLabel: t('savings-2', lang) }), inBudget: a.inBudget === 1,
    line: importedAccountLine(maskStored(a.iban), day && relativeDay(day, now, lang), a.balanceCents, lang),
  };
};

export function useImportedAccounts(): ImportedAccount[] | null {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const now = useClock();
  const real = useQuery({
    queryKey: [qk.bankDetail, 'imported', lang, amsterdamDay(now)], meta: FORMATTED,
    queryFn: async () => (await listUnlinkedAccounts(getDb())).map((a) => importedRow(a, now, lang)),
    enabled: !demo,
  });
  // The frame's own account; the fixture holds only those of its two banks.
  return demo ? [{ id: 0, name: t('savings-account', lang), line: importedAccountLine('NL•• •••• 3456', relativeDay('2026-09-01', now, lang), 420000, lang), inBudget: false }] : real.data ?? null;
}
