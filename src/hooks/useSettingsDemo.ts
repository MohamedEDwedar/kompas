// Settings view models (Stage D3, Task 2; real data in closeout B). One pure builder per screen group,
// taking `lang` explicitly so it's testable without React (src/hooks/__tests__/useSettingsDemo.test.ts);
// a thin `useXxx()` hook below each builder reads `useSession` and calls it.
//
// Demo mode reads the prototype's fixture values directly and synchronously (the visual gate sees them on
// the first frame). A real database goes through useSettingsData.ts's snapshot (settings rows, bank
// sessions, accounts, receipts) and shows the truthful state, "Nog niets" where nothing is configured.
import Constants from 'expo-constants';
import { useQuery } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { goals } from '@/data/schema';
import { getSetting } from '@/data/repos/settings';
import { listConnections, type Connection } from '@/data/repos/bankConnections';
import { bankClientFromStore } from '@/integrations/bank/credentials';
import { cachedAspsps } from '@/integrations/bank/connect';
import { callsToday, type CallLog } from '@/services/sync/throttle';
import { t, tr } from '@/i18n';
import {
  accountsCount, activeCount, camtAccounts, connectionsCount, connectionsSummary, expiresInDays, languageTheme, lastBackup, moreItems,
  photoReceipts, quietHoursValue, receiptSourcesState, tabBadge, lastSyncReceipts, mailOrders,
  backupWhen, bankRequestsToday, consentValidUntil,
} from '@/i18n/compose';
import { AI_TASKS, useSettingsSnapshot, type SettingsSnapshot, type AiTask } from './useSettingsData';
import { formatNumber } from '@/lib/format';
import { currentDigits } from '@/lib/money';
import { amsterdamDay, formatDay, formatTime, relativeDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { MAIL_SENDERS, SENDERS, type MailSenderRaw } from '@/data/demo/senders';
import { categoryColor } from '@/lib/theme';
import { color } from '@theme';
import { useSession, type Lang, type ThemeMode } from '@/state/session';
import { fixture } from '@/data/demo/fixture';
import type { IconName } from '@/components/icons.gen';
import providersJson from '../../config/providers.json';
import type { BackupEntry } from '@/services/backup/BackupService';
import type { KeepHistory } from '@/services/history';
import { descriptors, descriptorOf } from '@/integrations/receipts/registry';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

const theme = () => useSession.getState().theme;
const brand = () => color[theme()].brand;

// ---------------------------------------------------------------------------------------------
// Hub (prototype/parts/4-insights-settings.html:132-151, Screen/Settings)
// ---------------------------------------------------------------------------------------------
export type HubKey =
  | 'server' | 'banks' | 'receipts' | 'mail' | 'ai' | 'import' | 'backup' | 'reset' | 'telegram'
  | 'notifications' | 'language' | 'diagnostics' | 'about';

export interface HubRow {
  key: HubKey;
  label: string;
  value: string;
  tile: { icon: IconName; color: string };
  route: string;
  demoOnly?: boolean;
}

const HUB_ROUTES: Record<HubKey, string> = {
  server: '/settings/server',
  banks: '/settings/banks',
  receipts: '/settings/receipts',
  mail: '/settings/mail',
  ai: '/settings/ai',
  import: '/settings/import',
  backup: '/settings/backup',
  reset: '/settings/reset',
  telegram: '/settings/telegram',
  notifications: '/settings/notifications',
  language: '/settings/language',
  diagnostics: '/settings/diagnostics',
  about: '/settings/about',
};

// icon/tile-colour pairs read off the prototype's `--c:var(--cat-*)`/`--c:var(--color-brand)` per row
// (line 137-148); label/value per the task-2 brief's exact list.
//
// AI/Telegram labels: 'ai'/'telegram' ids don't exist in i18n/nl.json or design/strings.json (checked;
// 'bank'/'test' do, despite en:null, via t()'s Dutch fallback). Checked the actual rendering instead of
// guessing (fix-round-1 review): design/reference/{en,nl,ar}/settings.png all three show the bare
// literals "AI" and "Telegram" (prototype/parts/4-insights-settings.html:141,144 — no dict entry to
// translate them means the prototype's own JS falls back to the Dutch source unchanged, in every
// language) — so `tr('AI', lang)` / `tr('Telegram', lang)` is the right port, not a design-change gap.
const HUB_DEFS: {
  key: HubKey; label: (lang: Lang) => string; icon: IconName; tileColor: () => string; value: (lang: Lang) => string; demoOnly?: boolean;
}[] = [
  { key: 'server', label: (l) => t('server', l), icon: 'settings', tileColor: () => categoryColor('contracten'), value: (l) => t('connected-42-ms', l), demoOnly: true },
  { key: 'banks', label: (l) => t('banks', l), icon: 'bank', tileColor: brand, value: (l) => t('2-connections-1-expiring', l) },
  { key: 'receipts', label: (l) => t('receipts', l), icon: 'receipt', tileColor: () => categoryColor('uiteten'), value: (l) => t('lidl-ah-jumbo', l) },
  // task-3 review fix-round-1: the hub row's literal DOM text is capitalised "E-mail"
  // (prototype/parts/4-insights-settings.html:141) — a DIFFERENT source string from the lowercase
  // "e-mail" this used to read, and design/strings.json only ever carried the lowercase one because
  // extract.mjs's id-dedup silently overwrote "E-mail"'s entry with an unrelated third string
  // ("E-mail · 2") that happened to collide on the same counter-generated id (fixed in extract.mjs —
  // see its comment there; regenerated design/strings.json + i18n/*.json). "E-mail" now has its own id,
  // 'e-mail-2', carrying exactly the triple this row needs (en/nl "E-mail", ar "البريد الإلكتروني",
  // matching design/reference/*/settings.png in all three languages) — no more per-language branch.
  { key: 'mail', label: (l) => t('e-mail-2', l), icon: 'chat', tileColor: () => categoryColor('openstaand'), value: (l) => t('gmail-12-senders', l) },
  { key: 'ai', label: (l) => tr('AI', l), icon: 'zap', tileColor: () => categoryColor('kleding'), value: (l) => tr('DeepSeek', l) },
  { key: 'import', label: (l) => t('import', l), icon: 'upload', tileColor: () => categoryColor('wonen'), value: (l) => tr('CAMT', l) },
  { key: 'backup', label: (l) => t('backup', l), icon: 'shield', tileColor: () => categoryColor('inkomen'), value: (l) => t('last-today-14-02', l) },
  // Reset data (Oct 2026): start over per area or all at once.
  { key: 'reset', label: (l) => t('reset-data', l), icon: 'trash', tileColor: () => categoryColor('overig'), value: () => '' },
  { key: 'telegram', label: (l) => tr('Telegram', l), icon: 'send', tileColor: () => categoryColor('vervoer'), value: (l) => tr('@kompas_mo_bot', l), demoOnly: true },
  { key: 'notifications', label: (l) => t('notifications', l), icon: 'bell', tileColor: () => categoryColor('potjes'), value: (l) => t('quiet-22-00-07-00', l) },
  { key: 'language', label: (l) => t('language-theme', l), icon: 'globe', tileColor: () => categoryColor('vervoer'), value: (l) => t('english-light', l) },
  { key: 'diagnostics', label: (l) => t('diagnostics', l), icon: 'activity', tileColor: () => categoryColor('overig'), value: () => '' },
  { key: 'about', label: (l) => t('about', l), icon: 'kompas', tileColor: brand, value: (l) => t('kompas-0-1', l) },
];

// Outside demo each value is what the database really holds (closeout B). Store logins, mailboxes and the
// AI key live in later phases' stores (Phase 7/9, 6c, 1), so until then those read as not set up.
export interface HubReal { snap: SettingsSnapshot; themeMode: ThemeMode; now: Date; version: string }
function realHubValue(key: HubKey, lang: Lang, r: HubReal): string {
  const nothing = t('nothing-yet', lang);
  switch (key) {
    case 'banks': return r.snap.connections.length ? connectionsCount(r.snap.connections.length, lang) : nothing;
    case 'receipts': {
      const [a, b, c] = descriptors().filter((d) => d.kind === 'store').map((d) => !!r.snap.receiptSources[d.id]);
      return receiptSourcesState(!!a, !!b, !!c, lang);
    }
    case 'mail': return nothing;
    case 'ai': return r.snap.ai.categorise ? providerName(r.snap.ai.categorise.providerId) : nothing;
    case 'import': return tr('CAMT', lang);
    case 'backup': {
      const at = r.snap.backup.lastAt;
      return at ? lastBackup(relativeDay(amsterdamDay(new Date(at)), r.now, 'en'), formatTime(at, lang), lang) : nothing;
    }
    // 22:00–07:00 is the real default (docs/DECISIONS.md, defaults implied by the owner's answers).
    case 'notifications': return quietHoursValue(r.snap.quiet?.from ?? '22:00', r.snap.quiet?.to ?? '07:00', lang);
    case 'language': return languageTheme(lang, r.themeMode, lang);
    case 'about': return tr(`Kompas ${r.version}`, lang);
    default: return '';
  }
}

export function hubRows({ demo, lang, real }: { demo: boolean; lang: Lang; real?: HubReal }): HubRow[] {
  return HUB_DEFS.filter((d) => demo || !d.demoOnly).map((d) => ({
    key: d.key,
    label: d.label(lang),
    // Outside demo, values are blank until the snapshot has loaded.
    value: demo ? d.value(lang) : real ? realHubValue(d.key, lang, real) : '',
    tile: { icon: d.icon, color: d.tileColor() },
    route: HUB_ROUTES[d.key],
    demoOnly: d.demoOnly,
  }));
}

export function useSettingsHub(): { rows: HubRow[] } {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const themeMode = useSession((s) => s.themeMode);
  const now = useClock();
  const snap = useSettingsSnapshot();
  const real = snap ? { snap, themeMode, now, version: Constants.expoConfig?.version ?? '' } : undefined;
  return { rows: hubRows({ demo, lang, real }) };
}

// ---------------------------------------------------------------------------------------------
// Banks (prototype/parts/4c-extra-screens.html:125-139, Screen/SettingsBanks)
// ---------------------------------------------------------------------------------------------
export interface BankConnection {
  id: string;
  name: string;
  tileColor: string;
  icon: IconName;
  status?: { label: string; tone: 'fine' | 'tight' | 'over' };
  sub: string;
  route: string | null;
}
export interface BanksModel { summary: string; connections: BankConnection[] }

export function banksModel(lang: Lang): BanksModel {
  return {
    summary: t('2-connections-3-accounts', lang),
    connections: [
      {
        id: 'demo-abnamro', name: 'ABN AMRO', tileColor: brand(), icon: 'bank',
        status: { label: t('connected', lang), tone: 'fine' },
        sub: t('2-accounts-until-12-mar-updated-14-02', lang),
        route: '/settings/banks/demo-abnamro',
      },
      {
        id: 'demo-bunq', name: 'bunq', tileColor: categoryColor('vers'), icon: 'bank',
        status: { label: t('expires-in-3-days', lang), tone: 'tight' },
        sub: t('1-account-renew-consent', lang),
        route: '/settings/banks/demo-bunq',
      },
      // Screen/SettingsBanks' third row (a CAMT import, no live link): line 134 has no `onclick` and no
      // matching `accounts` row in the fixture (every seeded account is abnamro/bunq) — hardcoded here
      // to match the prototype rather than invented data (ruling 0).
      {
        id: 'camt', name: t('imported-camt', lang), tileColor: categoryColor('overig'), icon: 'upload',
        sub: t('1-account-no-connection', lang),
        route: null,
      },
    ],
  };
}

// Real data (closeout B, Phase 5): one row per connection, linking to its detail, then the prototype's
// "Geïmporteerd (CAMT)" row for accounts with no live link.
// Nothing at all reads "Nog niets" (the screen shows it inside the empty card).
const DAY_MS = 86_400_000;
export function realBanksModel(snap: SettingsSnapshot, now: Date, lang: Lang): BanksModel {
  const linked = snap.connections.reduce((a, c) => a + c.accountCount, 0);
  const connections: BankConnection[] = snap.connections.map((c, i) => {
    const until = c.validUntil.length === 10 ? `${c.validUntil}T23:59:59Z` : c.validUntil;
    const days = Math.ceil((new Date(until).getTime() - now.getTime()) / DAY_MS);
    const status = days <= 0 || c.status === 'expired'
      ? { label: t('expired', lang), tone: 'over' as const }
      : days <= 7 ? { label: expiresInDays(days, lang), tone: 'tight' as const } : { label: t('connected', lang), tone: 'fine' as const };
    const aspsp = aspspList().find((a) => a.id === c.bankKey || a.name === c.aspspName);
    // Phase 5: each connection opens its own detail screen (numeric id).
    return { id: `connection-${c.id}`, name: c.aspspName || aspsp?.name || t('bank', lang), tileColor: i === 0 ? brand() : aspsp?.tileColor ?? brand(), icon: 'bank', status, sub: accountsCount(c.accountCount, undefined, lang), route: `/settings/banks/${c.id}` };
  });
  if (snap.unlinkedAccounts > 0) {
    connections.push({ id: 'camt', name: t('imported-camt', lang), tileColor: categoryColor('overig'), icon: 'upload', sub: camtAccounts(snap.unlinkedAccounts, lang), route: null });
  }
  const accountTotal = linked + snap.unlinkedAccounts;
  return { summary: connections.length ? connectionsSummary(snap.connections.length, accountTotal, lang) : t('nothing-yet', lang), connections };
}
export function useBanks(): BanksModel | undefined {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const now = useClock();
  const snap = useSettingsSnapshot();
  return demo ? banksModel(lang) : snap && realBanksModel(snap, now, lang);
}

// ---------------------------------------------------------------------------------------------
// Bank detail (prototype/parts/4-insights-settings.html:154-172, Screen/SettingsBank)
// ---------------------------------------------------------------------------------------------
export interface BankAccountRow {
  name: string; kindLabel: string; ibanMasked: string; updated: string; balanceCents: number; goal?: string; inBudget: boolean;
  // Phase 5 (real): the stored account, for Meetellen.
  id?: number;
}
export interface BankDetail {
  name: string; validUntil: string; accounts: BankAccountRow[]; requestsToday: string;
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
  return { name: BANK_NAME[id], validUntil, accounts, requestsToday: t('bank-requests-today-2-of-4', lang) };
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
  const status = c.status === 'expired' || c.status === 'revoked'
    ? { label: t('expired', lang), tone: 'over' as const }
    : c.status === 'expiring' ? { label: expiresInDays(Math.max(1, Math.ceil((Date.parse(c.validUntil.length === 10 ? `${c.validUntil}T23:59:59Z` : c.validUntil) - now.getTime()) / DAY_MS)), lang), tone: 'tight' as const }
    : { label: t('connected', lang), tone: 'fine' as const };
  return {
    name: c.aspspName,
    validUntil: consentValidUntil(c.validUntil, lang),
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
    status,
  };
}

// ---------------------------------------------------------------------------------------------
// Add bank / AspspPicker (prototype/parts/4c-extra-screens.html:146-153, Screen/SettingsBankAdd).
// Fix-round-1 (controller review): moved out of BankAdd.tsx so every settings view-model value
// comes from this one place (D3 ruling 8) — same convention as Banks' own hardcoded CAMT row
// above: the seven demo ASPSPs and their tile colours are the task-4 brief's own fixed list, no
// real aggregator/ASPSP list exists yet.
// ---------------------------------------------------------------------------------------------
export interface AspspListing { id: string; name: string; tileColor: string; linked?: boolean; country?: string }
// `linked` ids: the demo links ABN AMRO; a real database marks the banks with a live session.
export function aspspList(linkedIds: string[] = ['abnamro']): AspspListing[] {
  return [
    { id: 'abnamro', name: 'ABN AMRO', tileColor: brand() },
    { id: 'ing', name: 'ING', tileColor: categoryColor('uiteten') },
    { id: 'rabobank', name: 'Rabobank', tileColor: categoryColor('vervoer') },
    { id: 'bunq', name: 'bunq', tileColor: categoryColor('vers') },
    { id: 'revolut', name: 'Revolut', tileColor: categoryColor('kleding') },
    { id: 'triodos', name: 'Triodos', tileColor: categoryColor('inkomen') },
    { id: 'asn', name: 'ASN Bank', tileColor: categoryColor('wonen') },
  ].map((a) => (linkedIds.includes(a.id) ? { ...a, linked: true } : a));
}
const ASPSP_COLORS = ['uiteten', 'vervoer', 'vers', 'kleding', 'inkomen', 'wonen'] as const;
// Outside demo (Phase 5): the aggregator's live list once an Enable Banking application is set up on this
// phone (ids are the bank names), else the fixed list; the banks already connected carry "al gekoppeld".
export function useAspsps(): AspspListing[] {
  const demo = useSession((s) => s.demo);
  const snap = useSettingsSnapshot();
  const now = useClock();
  const live = useQuery({
    queryKey: [qk.aspsps],
    queryFn: async () => {
      const client = await bankClientFromStore({ fetch: (...a) => fetch(...a), now: () => now });
      return client ? cachedAspsps(getDb(), client, now) : null;
    },
    enabled: !demo,
    staleTime: 3_600_000,
  });
  if (demo) return aspspList();
  const connected = (snap?.connections ?? []).map((c) => c.aspspName);
  if (!live.data) return aspspList((snap?.connections ?? []).flatMap((c) => (c.bankKey ? [c.bankKey] : [])));
  return live.data.map((a, i) => ({ id: a.name, name: a.name, country: a.country, tileColor: i === 0 && /^abn\s*amro/i.test(a.name) ? brand() : categoryColor(ASPSP_COLORS[i % ASPSP_COLORS.length]), ...(connected.includes(a.name) && { linked: true }) }));
}

// ---------------------------------------------------------------------------------------------
// Receipts (prototype/parts/4-insights-settings.html:174-188, Screen/SettingsReceipts)
// ---------------------------------------------------------------------------------------------
export interface ReceiptSourceRow {
  name: string; status?: string; sub: string; action?: { label: string; kind: 'logout' | 'login' | 'manage' };
  // Phase 7: the chip's tone (a failing store is 'tight') and the store the row's action is for.
  tone?: 'fine' | 'tight'; source?: string;
}
export function receiptSourcesModel(lang: Lang): ReceiptSourceRow[] {
  return [
    { name: 'Lidl Plus', status: t('signed-in', lang), sub: t('last-sync-13-58-12-receipts', lang), action: { label: t('sign-out', lang), kind: 'logout' } },
    { name: 'Albert Heijn', status: t('signed-in', lang), sub: t('last-sync-13-58-9-receipts', lang), action: { label: t('sign-out', lang), kind: 'logout' } },
    { name: 'Jumbo', sub: t('store-receipts-and-online-orders', lang), action: { label: t('sign-in', lang), kind: 'login' }, source: 'jumbo' },
    { name: t('photo', lang), status: t('always-on', lang), sub: t('scan-with-the-camera-3-receipts-this-period', lang) },
    { name: t('e-mail-2', lang), status: t('connected', lang), sub: t('orders-from-approved-senders-4-this-period', lang), action: { label: t('manage', lang), kind: 'manage' } },
  ];
}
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
      : { name: t('e-mail-2', lang), sub: t('orders-from-approved-senders', lang), action: { label: t('manage', lang), kind: 'manage' } },
  ];
}
export function useReceiptSources(): ReceiptSourceRow[] | undefined {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const snap = useSettingsSnapshot();
  const now = useClock();
  return demo ? receiptSourcesModel(lang) : snap && realReceiptSourcesModel(snap, lang, now);
}

// ---------------------------------------------------------------------------------------------
// Mail (prototype/parts/4c-extra-screens.html:159-182, Screen/SettingsMail)
// ---------------------------------------------------------------------------------------------
export interface MailModel {
  // id/expired: a real mailbox (Phase 6c); the demo's has neither.
  mailboxes: { label: string; sub: string; id?: number; expired?: boolean }[];
  // Afzenders section (closeout #54): every figure is counted from the sender rows, not a literal id.
  activeMeta: string;
  chips: { active: string; proposed: string; blocked: string };
  senders: { name: string; initials: string; categoryKey: string; sub: string }[];
  more: string | null;
  // Inbox → E-mail → Blocked (Oct 2026): every blocked sender.
  blocked: { name: string; initials: string; categoryKey: string; sub: string }[];
}
export interface MailData { mailboxes: MailModel['mailboxes']; senders: MailSenderRaw[]; proposed: number }
// The list shows the first five active senders and folds the rest into "… N meer" (the prototype's split).
const MAIL_SHOWN = 5;
export function mailModel(lang: Lang, data: MailData): MailModel {
  const active = data.senders.filter((s) => s.status === 'active');
  const blockedRows = data.senders.filter((s) => s.status === 'blocked');
  const blocked = blockedRows.length;
  const row = (s: MailSenderRaw) => ({ name: s.name, initials: s.initials ?? s.name.slice(0, 2).toUpperCase(), categoryKey: s.categoryKey ?? 'overig', sub: s.subId ? t(s.subId, lang) : s.sub ?? '' });
  const shown = active.slice(0, MAIL_SHOWN);
  const more = active.length - shown.length;
  return {
    mailboxes: data.mailboxes,
    activeMeta: activeCount(active.length, lang),
    chips: {
      active: tabBadge('Active', active.length, lang),
      proposed: tabBadge('Proposed', data.proposed, lang),
      blocked: tabBadge('Blocked', blocked, lang),
    },
    senders: shown.map(row),
    more: more > 0 ? moreItems(more, lang) : null,
    blocked: blockedRows.map(row),
  };
}
// Demo: the prototype's mailbox and sender rows. A real database has no mailbox or sender store until
// Phase 6c (mail_accounts / mail_senders), so it has none of either, and no proposals (listSenders).
export function mailData(demo: boolean, lang: Lang): MailData {
  return demo
    ? { mailboxes: [{ label: 'Gmail · m•••••@gmail.com', sub: t('read-only-last-sync-13-58-4-new', lang) }], senders: MAIL_SENDERS, proposed: SENDERS.length }
    : { mailboxes: [], senders: [], proposed: 0 };
}
export function useMail(): MailModel {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  return mailModel(lang, mailData(demo, lang));
}

// ---------------------------------------------------------------------------------------------
// AI (prototype/parts/4-insights-settings.html:203-221, Screen/SettingsAI) + config/providers.json
// ---------------------------------------------------------------------------------------------
export interface Provider {
  // `short` is the Segmented control's single-line label (ProviderPicker.tsx, controller ruling U,
  // task-6 fix round 2) for the three brand presets; the "Anders" custom preset has none — its segment
  // label is the translated `anders` string id instead, since it's copy, not a brand name.
  id: string; displayName: string; short?: string; base_url: string; key_hint: string; policy_url: string;
  models_endpoint: boolean; recommended: { text: string[]; vision: string[] };
}
const PROVIDERS = providersJson as Provider[];
const providerName = (id: string) => PROVIDERS.find((p) => p.id === id)?.displayName ?? id;

export interface AiSettingsModel {
  tasks: { key: AiTask; label: string; value: string }[];
  keyLabel: string;
  keyMasked: string;
  // Shown in the key field when no key is readable (real mode: "Nog niets").
  keyPlaceholder?: string;
  providers: Provider[];
}
const AI_TASK_LABEL: Record<AiTask, string> = { categorise: 'categorise', receiptVision: 'read-receipts', itemKinds: 'classify-items', explain: 'explanations', chat: 'chat' };
export function aiSettingsModel(lang: Lang): AiSettingsModel {
  const values: Record<AiTask, string> = { categorise: 'DeepSeek · deepseek-chat', receiptVision: 'OpenRouter · gemini-flash', itemKinds: 'DeepSeek', explain: 'DeepSeek', chat: 'Ollama (LAN)' };
  return {
    tasks: AI_TASKS.map((key) => ({ key, label: t(AI_TASK_LABEL[key], lang), value: values[key] })),
    keyLabel: t('deepseek-api-key', lang),
    keyMasked: 'sk-••••••••••••••••4f2a',
    providers: PROVIDERS,
  };
}
// Task 4b: Settings → AI shows the model choice from useSmartAssistant; this model keeps the task labels and the
// provider presets ProviderPicker reads.

// ---------------------------------------------------------------------------------------------
// Backup (prototype/parts/4-insights-settings.html:234-253, Screen/SettingsBackup)
// ---------------------------------------------------------------------------------------------
export interface BackupModel {
  folder: string;
  // Whether a folder is chosen (Phase 1's pickFolder); without one there is nothing to back up to or restore from.
  folderSet: boolean;
  passphrase: string | undefined;
  includeReceipts: boolean;
  history: { label: string; size: string }[];
  // Dutch-source label of the backup Restore would use ("gisteren 14:00"), for restoreBody().
  restoreFrom: string | null;
  // Keep history (Oct 2026): the window of transactions, receipts and purchases kept on the phone.
  keep: KeepHistory;
}
export function backupModel(lang: Lang): BackupModel {
  return {
    folder: 'Downloads/Kompas',
    folderSet: true,
    passphrase: t('set', lang),
    includeReceipts: true,
    history: [
      { label: t('today-14-02', lang), size: mb(4_200_000, lang) },
      { label: t('yesterday-14-00', lang), size: mb(4_100_000, lang) },
      { label: tr('11 Sep', lang), size: mb(4_100_000, lang) },
    ],
    restoreFrom: 'yesterday 14:00',
    keep: 'all',
  };
}
// Real data (closeout B): Phase 1's `backup.*` settings. A folder shows its last path segment, the
// passphrase "ingesteld" once set, the receipts switch the stored choice (off by default, owner decision
// #6). The history is the folder's own backups (Phase 1 Task 10's listBackups, newest first, the last 5 per
// §5.29); before the folder has been listed, the last backup this phone made. Unset reads "Nog niets".
const mb = (bytes: number, lang: Lang) => `${formatNumber(bytes / 1_000_000, { lang, decimals: 1, digits: currentDigits(lang) })} MB`;
const HISTORY = 5;
export function backupLabel(iso: string, now: Date, lang: Lang): string {
  return backupWhen(relativeDay(amsterdamDay(new Date(iso)), now, 'en'), formatTime(iso, lang), lang);
}
export function realBackupModel(snap: SettingsSnapshot, now: Date, lang: Lang, backups?: BackupEntry[]): BackupModel {
  const { folderUri, passphraseSet, includeImages, lastAt, lastBytes } = snap.backup;
  const nothing = t('nothing-yet', lang);
  const history = backups?.length
    ? backups.slice(0, HISTORY).map((b) => ({ label: backupLabel(b.createdAt, now, lang), size: mb(b.bytes, lang) }))
    : lastAt ? [{ label: backupLabel(lastAt, now, lang), size: lastBytes != null ? mb(lastBytes, lang) : '' }] : [];
  return {
    folder: folderUri ? decodeURIComponent(folderUri).split(/[/:]/).filter(Boolean).pop() ?? folderUri : nothing,
    folderSet: !!folderUri,
    passphrase: passphraseSet ? t('set', lang) : nothing,
    includeReceipts: includeImages,
    history,
    restoreFrom: lastAt ? backupLabel(lastAt, now, 'en') : null,
    keep: snap.backup.keep,
  };
}
export function useBackup(backups?: BackupEntry[]): BackupModel | undefined {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const now = useClock();
  const snap = useSettingsSnapshot();
  return demo ? backupModel(lang) : snap && realBackupModel(snap, now, lang, backups);
}

// ---------------------------------------------------------------------------------------------
// Notifications (prototype/parts/4-insights-settings.html:255-284, Screen/SettingsNotifications)
// ---------------------------------------------------------------------------------------------
export interface NotificationSettingsModel {
  quiet: { from: string; to: string };
  kinds: { key: string; label: string; on: boolean }[];
  previews: { app: string; title: string; body: string; action?: string }[];
}
export function notificationSettingsModel(lang: Lang): NotificationSettingsModel {
  return {
    quiet: { from: '22:00', to: '07:00' },
    kinds: [
      { key: 'daily', label: t('daily-allowance', lang), on: true },
      { key: 'fixed', label: t('fixed-costs', lang), on: true },
      { key: 'payday', label: t('salary-savings', lang), on: true },
      { key: 'wishes', label: t('wishes-weekly-review', lang), on: true },
      { key: 'contracts', label: t('contracts', lang), on: false },
      { key: 'bank', label: t('bank', lang), on: true },
    ],
    previews: [
      { app: t('kompas-now', lang), title: t('eur-23-today', lang), body: t('11-days-to-payday-fixed-costs-are-covered', lang) },
      { app: t('kompas-08-00', lang), title: t('sneakers-eur-80-beslis-nu', lang), body: t('fits-your-daily-budget-now-eur-23', lang), action: t('decide', lang) },
      { app: t('kompas-07-30', lang), title: t('rent-eur-1-150-on-thursday', lang), body: t('balance-after-other-fixed-costs-eur-1-340', lang) },
      { app: t('kompas-now', lang), title: t('rent-is-at-risk', lang), body: t('on-thursday-you-are-eur-210-short-open-kompas-fo', lang), action: t('open', lang) },
      { app: t('kompas-08-00', lang), title: t('salary-expected-today', lang), body: t('set-eur-250-aside-for-buffer', lang), action: t('open-abn-amro', lang) },
      { app: t('kompas-sun-18-00', lang), title: t('weekly-review-ready', lang), body: t('2-minutes-4-transactions-to-categorise-2', lang), action: t('open', lang) },
      { app: t('kompas-09-00', lang), title: t('energy-contract-ends-on-1-mar', lang), body: t('notice-period-until-30-jan-compare-providers', lang) },
      { app: t('kompas-09-00', lang), title: t('bank-connection-expires-in-3-days', lang), body: t('renew-your-consent-in-settings', lang), action: t('renew', lang) },
      { app: t('kompas-09-00', lang), title: t('kompas-has-not-updated-for-3-days', lang), body: t('open-the-app-to-fetch-your-transactions', lang) },
    ],
  };
}
// Real data (closeout C): the stored quiet hours and kind toggles (`notifications.quiet`,
// `notifications.kinds`, keyed by Phase 6a's KindGroup names), else the defaults, which are the owner's
// (docs/DECISIONS.md: quiet 22:00–07:00; every kind on except contracts, as the prototype shows). The
// preview cards are the prototype's static "Zo zien ze eruit" examples of the notification style, not
// data, so they show in both modes.
export function realNotificationSettings(snap: SettingsSnapshot, lang: Lang): NotificationSettingsModel {
  const base = notificationSettingsModel(lang);
  return {
    ...base,
    quiet: snap.quiet ?? base.quiet,
    kinds: base.kinds.map((k) => ({ ...k, on: snap.notificationKinds?.[k.key] ?? k.on })),
  };
}
export function useNotificationSettings(): NotificationSettingsModel | undefined {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const snap = useSettingsSnapshot();
  return demo ? notificationSettingsModel(lang) : snap && realNotificationSettings(snap, lang);
}

// ---------------------------------------------------------------------------------------------
// Diagnostics (prototype/parts/4-insights-settings.html:286-302, Screen/SettingsDiagnostics)
// ---------------------------------------------------------------------------------------------
// Demo rows only; src/hooks/useDiagnostics.ts serves a real database from `sync_runs` (closeout #57).
// `aiCalls`: the AI calls this month (Phase 1 Task 11), real data only — the demo state has none.
// aiPerTask / lastSync (deferred items 2 and 4): real data only, hidden in the prototype's demo frame.
export interface DiagnosticsModel { requestsToday: string; aiCalls?: string; aiPerTask?: string; lastSync?: string; runs: { job: string; sub: string; status: 'ok' | 'error' }[] }
export function diagnosticsModel(lang: Lang): DiagnosticsModel {
  return {
    requestsToday: t('bank-requests-today-2-of-4', lang),
    runs: [
      { job: t('bank', lang), sub: t('14-02-3-new-0-duplicates', lang), status: 'ok' },
      { job: 'Lidl Plus', sub: t('13-58-1-receipt', lang), status: 'ok' },
      { job: 'Albert Heijn', sub: t('13-58-0-receipts', lang), status: 'ok' },
      { job: t('bank', lang), sub: t('08-00-timed-out-after-30-s', lang), status: 'error' },
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// Log viewer (prototype/parts/4c-extra-screens.html:228-246, Screen/SettingsLog) — always LTR, never
// translated (d3-rulings / plan's Global Constraints: "log lines are LtrText").
// ---------------------------------------------------------------------------------------------
export type LogFilter = 'all' | 'errors' | 'bank' | 'receipts' | 'ai';
type LogCategory = 'bank' | 'receipts' | 'ai' | 'mail' | 'alerts' | 'scheduler';
const LOG_LINES: { text: string; error: boolean; category: LogCategory }[] = [
  { text: '14:02:11 bank.sync abnamro ok inserted=3 skipped=41 359ms', error: false, category: 'bank' },
  { text: '14:02:10 bank.sync abnamro balance=•••• accounts=2', error: false, category: 'bank' },
  { text: '13:58:40 receipts.lidl ok new=1 380ms', error: false, category: 'receipts' },
  { text: '13:58:39 receipts.ah ok new=0 512ms', error: false, category: 'receipts' },
  { text: '13:58:20 mail.sync gmail headers=18 parsed=4 skipped=14', error: false, category: 'mail' },
  { text: '13:58:22 ai.extract deepseek tokens=1.2k 2.1s conf=0.91', error: false, category: 'ai' },
  { text: '13:40:02 alerts.eval fired=recurring_candidate(Disney+)', error: false, category: 'alerts' },
  { text: '08:00:31 bank.sync abnamro ERROR timeout after 30s', error: true, category: 'bank' },
  { text: '08:00:00 scheduler tick jobs=4', error: false, category: 'scheduler' },
];

// prototype's filter chips (Alles/Fouten/Bank/Bonnen/AI, line 232) carry no onclick handler — the
// filtering behaviour itself is this task's own interface (useLogLines(filter)), not ported from the
// prototype; 'mail'/'alerts'/'scheduler' lines have no matching chip, so they show only under 'all'.
// Demo lines only; src/hooks/useDiagnostics.ts reads the real log outside demo (closeout #57).
export function logLines(filter: LogFilter): { text: string; error: boolean }[] {
  const rows = filter === 'all' ? LOG_LINES : filter === 'errors' ? LOG_LINES.filter((l) => l.error) : LOG_LINES.filter((l) => l.category === filter);
  return rows.map(({ text, error }) => ({ text, error }));
}

// ---------------------------------------------------------------------------------------------
// About (prototype/parts/4c-extra-screens.html:212-225, Screen/SettingsAbout) — version/server are
// technical identifiers (like a build number or an IBAN), not sentence-level UI text; no lang needed.
// review fix-round-1: outside demo, the version reads the real app config (task-3-brief.md Step 4)
// instead of the prototype's fixture text. `Constants.nativeBuildVersion` was removed from expo-constants
// some SDKs ago (the docs now point at expo-application's Application.nativeBuildVersion instead, which
// isn't installed here) — it still type-checks (NativeConstants intersects Record<string, any>) and
// reads as `undefined` at runtime rather than throwing, so the build suffix is dropped when it's unset
// instead of ever rendering "(build undefined)".
// ---------------------------------------------------------------------------------------------
// `server` is null outside demo: the phone build talks to no Kompas server (the prototype's Server and
// Telegram rows are the server variant's, demo-only in the hub), so About shows no server line.
export interface AboutModel { version: string; server: string | null }
export function aboutModel(demo: boolean): AboutModel {
  if (demo) return { version: '0.1 (build 42)', server: 'Kompas.Api 0.8' };
  const version = Constants.expoConfig?.version ?? '';
  const build = Constants.nativeBuildVersion as string | number | undefined;
  return { version: build ? `${version} (build ${build})` : version, server: null };
}
export function useAbout(): AboutModel { return aboutModel(useSession((s) => s.demo)); }
