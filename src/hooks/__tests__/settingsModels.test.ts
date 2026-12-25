import { t } from '@/i18n';
import { makeTestDb } from '@/data/__tests__/testDb';
import { ne } from 'drizzle-orm';
import { mailSenders } from '@/data/schema';
import { insertMailAccount, upsertSender } from '@/data/repos/mail';
import { insertReceipt } from '@/data/repos/receipts';
import { loadSettingsSnapshot } from '../useSettingsData';
// review fix-round-1: aboutModel(false) reads Constants.expoConfig.version / .nativeBuildVersion
// (src/hooks/settings/about.ts) — mocked here so the "outside demo" test is deterministic rather than
// depending on whatever jest-expo's own Constants mock happens to return (an empty {} expoConfig).
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.2.3' }, nativeBuildVersion: 44 } }));

import { realReceiptSourcesModel, receiptSourcesModel } from '../settings/receiptSources';
import { hubRows } from '../settings/hub';
import { sourceRows } from '../settings/sources';
import { banksModel } from '../settings/banks';
import { aspspList } from '../settings/aspsps';
import { bankDetail } from '../settings/bankDetail';
import { mailModel, mailData } from '../settings/mail';
import { aiSettingsModel } from '../settings/ai';
import { backupModel } from '../settings/backup';
import { notificationSettingsModel, realNotificationSettings } from '../settings/notifications';
import { diagnosticsModel, logLines } from '../settings/diagnostics';
import { aboutModel } from '../settings/about';

const HUB_KEYS = ['sources', 'assistant', 'household', 'notifications', 'backup', 'language', 'about', 'diagnostics'];
test('the hub has the eight rows of the C2 frame, in order, in demo and outside it', () => {
  expect(hubRows({ demo: true, lang: 'nl' }).map((r) => r.key)).toEqual(HUB_KEYS);
  expect(hubRows({ demo: false, lang: 'nl' }).map((r) => r.key)).toEqual(HUB_KEYS);
});
test('hub row values match the prototype (nl)', () => {
  const byKey = Object.fromEntries(hubRows({ demo: true, lang: 'nl' }).map((r) => [r.key, r.value]));
  expect(byKey.sources).toBe('4 verbonden');
  expect(byKey.assistant).toBe('DeepSeek');
  expect(byKey.household).toBe('2 personen');
  expect(byKey.backup).toBe('laatste: vandaag 14:02');
  expect(byKey.notifications).toBe('stil 22:00–07:00');
  expect(byKey.language).toBe('English, licht');
  expect(byKey.diagnostics).toBe('');
  expect(byKey.about).toBe('Kompas 0.1');
});
test('the Household row: the demo household of two', () => {
  expect(hubRows({ demo: true, lang: 'en' }).find((r) => r.key === 'household')).toMatchObject({ value: '2 members', route: '/settings/household' });
});

// Every row's label in every language, so a typo'd id (t() falls back to the raw id) fails here.
const HUB_LABELS: Record<'nl' | 'en' | 'ar', string[]> = {
  nl: ['Bronnen', 'Assistent', 'Huishouden', 'Meldingen', 'Back-up', 'Taal', 'Over', 'Diagnose'],
  en: ['Sources', 'Assistant', 'Household', 'Notifications', 'Backup', 'Language', 'About', 'Diagnostics'],
  ar: ['المصادر', 'المساعد', 'الأسرة', 'الإشعارات', 'النسخ الاحتياطي', 'اللغة', 'حول', 'التشخيص'],
};
test.each(['nl', 'en', 'ar'] as const)('every hub row has a real label, not its raw id (%s)', (lang) => {
  expect(hubRows({ demo: true, lang }).map((r) => r.label)).toEqual(HUB_LABELS[lang]);
});

test('banks summary and the three connections (ABN AMRO, bunq, CAMT import)', () => {
  const m = banksModel('nl');
  expect(m.summary).toBe('2 koppelingen · 3 rekeningen');
  expect(m.connections.map((c) => c.name)).toEqual(['ABN AMRO', 'bunq', 'Geïmporteerde afschriften']);
  expect(m.connections[0].status).toEqual({ label: 'verbonden', tone: 'fine' });
  expect(m.connections[1].status).toEqual({ label: 'verloopt over 3 dagen', tone: 'tight' });
  expect(m.connections[2].status).toBeUndefined();
  expect(m.connections[2].route).toBe('/settings/sources/banks/imported'); // C7 C-25
});

test('bank detail: ABN AMRO has both accounts, matching the prototype amounts', () => {
  const bank = bankDetail('demo-abnamro', 'nl');
  expect(bank?.name).toBe('ABN AMRO');
  expect(bank?.validUntil).toBe('Toestemming geldig tot 12 mrt 2027');
  expect(bank?.accounts).toEqual([
    { name: 'Betaalrekening', kindLabel: 'betaal', ibanMasked: 'NL•• •••• 1234', updated: '14:02', balanceCents: 181240, goal: undefined, inBudget: true },
    { name: 'Spaarrekening', kindLabel: 'spaar', ibanMasked: 'NL•• •••• 5678', updated: '14:02', balanceCents: 96000, goal: 'Buffer', inBudget: false },
  ]);
});
test('bank detail: unknown id returns null', () => {
  expect(bankDetail('nope', 'nl')).toBeNull();
});
test('bank detail: bunq has its own account and an expiry-based validUntil', () => {
  const bank = bankDetail('demo-bunq', 'nl');
  expect(bank?.name).toBe('bunq');
  expect(bank?.validUntil).toBe('verloopt over 3 dagen');
  expect(bank?.accounts).toHaveLength(1);
});

test('receipt sources: five rows, Jumbo needs a login action', () => {
  const rows = receiptSourcesModel('nl');
  expect(rows.map((r) => r.name)).toEqual(['Lidl Plus', 'Albert Heijn', 'Jumbo', 'Foto', 'E-mail']);
  const jumbo = rows.find((r) => r.name === 'Jumbo')!;
  expect(jumbo.status).toBeUndefined();
  expect(jumbo.action).toEqual({ label: 'Inloggen', kind: 'login' });
});

test('mail (demo): the prototype figures are counted from the demo sender rows', () => {
  const m = mailModel('nl', mailData(true, 'nl'));
  expect(m.mailboxes).toHaveLength(1);
  expect([m.chips.active, m.chips.proposed, m.chips.blocked, m.more]).toEqual(['Actief · 12', 'Voorgesteld · 2', 'Geblokkeerd · 1', '… 7 meer']);
  expect(m.senders.map((s) => s.name)).toEqual(['bol.com', 'Klarna', 'Coolblue', 'Netflix', 'Tikkie']);
  // Identical to the prototype's own dictionary entries in every language.
  for (const lang of ['en', 'nl', 'ar'] as const) {
    const l = mailModel(lang, mailData(true, lang));
    expect([l.chips.active, l.chips.proposed, l.chips.blocked, l.more]).toEqual(
      [t('active-12', lang), t('proposed-2', lang), t('blocked-1', lang), t('7-more', lang)],
    );
  }
});

test('mail (real): no mailbox or sender rows outside demo, zero counts, no "more" row', () => {
  const m = mailModel('en', mailData(false, 'en'));
  expect([m.mailboxes, m.senders, m.more]).toEqual([[], [], null]);
  expect([m.chips.active, m.chips.proposed, m.chips.blocked]).toEqual(['Active · 0', 'Proposed · 0', 'Blocked · 0']);
});

test('mail counts compose for any number, with the Arabic 3-10 plural', () => {
  const senders = Array.from({ length: 8 }, (_, i) => ({ name: `S${i}`, status: 'active' as const }));
  const en = mailModel('en', { mailboxes: [], senders, proposed: 0 });
  expect([en.chips.active, en.more]).toEqual(['Active · 8', '… 3 more']);
  const ar = mailModel('ar', { mailboxes: [], senders, proposed: 0 });
  expect(ar.more).toBe('… ٣ أخرى');
});

test('AI: per-task values and the four provider presets', () => {
  const m = aiSettingsModel('nl');
  expect(m.tasks.map((t) => t.value)).toEqual(['DeepSeek · deepseek-chat', 'OpenRouter · gemini-flash', 'DeepSeek', 'DeepSeek', 'Ollama (LAN)']);
  expect(m.providers.map((p) => p.id)).toEqual(['deepseek', 'gemini', 'openai', 'custom']);
  expect(m.providers[0].recommended).toEqual({ text: ['chat', 'flash', 'mini'], vision: ['flash', 'vision', '4o'] });
});

test('backup: folder, three history rows matching the prototype sizes', () => {
  const m = backupModel('nl');
  expect(m.folder).toBe('Downloads/Kompas');
  expect(m.history).toEqual([
    { label: 'vandaag 14:02', size: '4,2 MB' },
    { label: 'gisteren 14:00', size: '4,1 MB' },
    { label: '11 sep', size: '4,1 MB' },
  ]);
});

test('notifications: quiet hours, six kinds (the end-date reminders off), nine previews', () => {
  const m = notificationSettingsModel('nl');
  expect(m.quiet).toEqual({ from: '22:00', to: '07:00' });
  expect(m.kinds.find((k) => k.key === 'contracts')?.on).toBe(false);
  expect(m.kinds.find((k) => k.key === 'contracts')?.label).toBe('Vaste lasten die aflopen'); // the toggle for the end-date reminders (Contracts is a Fixed-costs filter now)
  expect(m.kinds.filter((k) => k.on)).toHaveLength(5);
  expect(m.previews).toHaveLength(9);
  expect(m.previews[1].action).toBe('Beslissen');
});

test('diagnostics: four runs, the second bank run is an error', () => {
  const m = diagnosticsModel('nl');
  expect(m.runs.map((r) => r.status)).toEqual(['ok', 'ok', 'ok', 'error']);
  expect(m.runs[3].sub).toBe('08:00 · time-out na 30 s');
});

test('log lines: nine prototype lines, one error, filterable by category', () => {
  expect(logLines('all')).toHaveLength(9);
  expect(logLines('errors')).toEqual([{ text: '08:00:31 bank.sync abnamro ERROR timeout after 30s', error: true }]);
  expect(logLines('bank')).toHaveLength(3);
  expect(logLines('receipts')).toHaveLength(2);
  expect(logLines('ai')).toHaveLength(1);
});

test('about: demo mode uses the prototype fixture', () => {
  expect(aboutModel(true)).toEqual({ version: '0.1 (build 42)', server: 'Kompas.Api 0.8' });
});

test('about: outside demo, version comes from Constants.expoConfig + nativeBuildVersion', () => {
  expect(aboutModel(false)).toEqual({ version: '1.2.3 (build 44)', server: null });
});

// Closeout B: the real-data snapshot every Settings builder reads, loaded from a real (non-demo) database.
describe('loadSettingsSnapshot on a real database', () => {
  test('an empty database holds nothing configured and the owner-decision defaults', async () => {
    const snap = await loadSettingsSnapshot(makeTestDb().db, new Date('2026-09-13T12:00:00Z'));
    expect(snap).toEqual({
      quiet: null, notificationKinds: null, connections: [], unlinkedAccounts: 0, photoReceipts: 0,
      ai: { categorise: null, receiptVision: null, itemKinds: null, explain: null, chat: null }, aiDefault: null,
      backup: { folderUri: null, passphraseSet: false, includeImages: false, lastAt: null, lastBytes: null, keep: 'all' },
      receiptSources: { lidl: null, ah: null, jumbo: null, mail: { connected: false, orders: 0, providers: [], senders: 0 } }, shareMembers: 0,
      sources: [], readAt: expect.any(Date),
    });
  });

  // An order e-mail is a receipt (C1): the mail source counts the mail receipts of this cycle.
  test('the mail source counts the mail receipts of this cycle', async () => {
    const { db } = makeTestDb();
    await insertReceipt(db, { source: 'mail', externalId: 'mail:a', merchant: 'bol.com', store: null, purchasedAt: '2026-09-10', totalCents: 1000, imagePath: null, rawJson: null }, []);
    await insertReceipt(db, { source: 'mail', externalId: 'mail:b', merchant: 'bol.com', store: null, purchasedAt: '2026-05-10', totalCents: 1000, imagePath: null, rawJson: null }, []);
    expect((await loadSettingsSnapshot(db, new Date('2026-09-13T12:00:00Z'))).receiptSources.mail.orders).toBe(1);
  });
});

// Phase 7 Task 7: Settings → Bonnen from the store sources' state, in the prototype's row order.
describe('real receipt sources from the registry', () => {
  const NOW0 = new Date('2026-09-13T12:00:00Z');
  const snap0 = { photoReceipts: 3, receiptSources: { mail: { connected: false, orders: 0 } } } as unknown as Parameters<typeof realReceiptSourcesModel>[0];
  test('one row per store descriptor in config order, then photo and e-mail; Jumbo keeps its descriptor sub', () => {
    const rows = realReceiptSourcesModel(snap0, 'en', NOW0);
    expect(rows.map((r) => r.name)).toEqual(['Lidl Plus', 'Albert Heijn', 'Jumbo', 'Photo', 'E-mail']);
    expect(rows.map((r) => r.sub).slice(0, 3)).toEqual(['not signed in', 'not signed in', 'receipts from the shop and its website']);
  });
  test('a fourth store adapter shows as a row with no screen edit', () => {
    jest.isolateModules(() => {
      jest.doMock('@/integrations/receipts/registry', () => {
        const real = jest.requireActual('@/integrations/receipts/registry');
        const extra = { id: 'teststore', name: 'Test Store', kind: 'store', auth: 'webview_oauth', merchantAliases: [] };
        return { ...real, descriptors: () => [...real.descriptors().slice(0, 4), extra, ...real.descriptors().slice(4)], descriptorOf: (id: string) => (id === 'teststore' ? extra : real.descriptorOf(id)) };
      });
      const { realReceiptSourcesModel: model } = require('@/hooks/settings/receiptSources');
      expect(model(snap0, 'en', NOW0).map((r: { name: string }) => r.name)).toContain('Test Store');
    });
  });
});

describe('real receipt sources', () => {
  const NOW = new Date('2026-09-13T12:00:00Z');
  const base = { photoReceipts: 3, receiptSources: { lidl: null, ah: null, jumbo: null, mail: { connected: false, orders: 0 } } } as unknown as Parameters<typeof realReceiptSourcesModel>[0];
  test('nothing logged in: log in to Lidl Plus and Albert Heijn, e-mail without a count', () => {
    const rows = realReceiptSourcesModel(base, 'nl', NOW);
    expect(rows.map((r) => [r.name, r.status ?? null, r.sub, r.action?.kind ?? null])).toEqual([
      ['Lidl Plus', null, 'niet ingelogd', 'login'], ['Albert Heijn', null, 'niet ingelogd', 'login'],
      ['Jumbo', null, 'bonnen uit de winkel en van de website', 'login'], ['Foto', 'altijd aan', 'scan met de camera · 3 bonnen deze periode', null],
      ['E-mail', null, 'bonnen van goedgekeurde afzenders', 'manage'],
    ]);
    expect(rows.map((r) => r.source ?? null)).toEqual(['lidl', 'ah', 'jumbo', null, null]);
  });
  test('logged in, synced today and failing: last sync and receipts, the error chip, log out', () => {
    const snap = { ...base, receiptSources: {
      lidl: { status: 'ok', lastSync: '2026-09-13T11:58:00Z', receipts: 12 },
      ah: { status: 'error', lastSync: '2026-09-05T08:00:00Z', receipts: 1 },
      mail: { connected: true, orders: 4 },
    } } as unknown as Parameters<typeof realReceiptSourcesModel>[0];
    const nl = realReceiptSourcesModel(snap, 'nl', NOW);
    expect(nl[0]).toMatchObject({ name: 'Lidl Plus', status: 'ingelogd', tone: 'fine', sub: 'laatste sync 13:58 · 12 bonnen', action: { kind: 'logout', label: 'Uitloggen' } });
    expect(nl[1]).toMatchObject({ name: 'Albert Heijn', status: 'fout', tone: 'tight', sub: 'laatste sync 5 sep · 1 bon', action: { kind: 'logout' } });
    expect(nl[4]).toMatchObject({ status: 'verbonden', sub: 'bonnen van goedgekeurde afzenders · 4 deze periode', action: { kind: 'manage' } });
    const en = realReceiptSourcesModel(snap, 'en', NOW);
    expect([en[0].sub, en[1].sub, en[1].status, en[4].sub]).toEqual(['last sync 13:58 · 12 receipts', 'last sync 5 Sep · 1 receipt', 'error', 'receipts from approved senders · 4 this period']);
    const ar = realReceiptSourcesModel(snap, 'ar', NOW);
    expect([ar[0].sub, ar[1].sub, ar[4].sub]).toEqual(['آخر مزامنة ١٣:٥٨ · ١٢ إيصالًا', 'آخر مزامنة ٥ سبتمبر · إيصال واحد', 'إيصالات من مرسلين معتمدين · ٤ في هذه الفترة']);
  });
  // Phase 9: Jumbo logged in reads like the other stores; logged out it keeps the prototype's "bonnen uit de winkel en van de website".
  test('Jumbo logged in: its last sync and receipts, log out', () => {
    const snap = { ...base, receiptSources: { ...base.receiptSources, jumbo: { status: 'ok', lastSync: '2026-09-13T11:58:00Z', receipts: 2 } } } as unknown as Parameters<typeof realReceiptSourcesModel>[0];
    expect(realReceiptSourcesModel(snap, 'nl', NOW)[2]).toMatchObject({ name: 'Jumbo', status: 'ingelogd', sub: 'laatste sync 13:58 · 2 bonnen', action: { kind: 'logout' }, source: 'jumbo' });
  });
  test('a store whose saved login was refused reads "Not signed in" with Sign in', () => {
    const snap = { ...base, receiptSources: { ...base.receiptSources, lidl: { status: 'not_logged_in', lastSync: '2026-09-12T08:00:00Z', receipts: 3 } } } as unknown as Parameters<typeof realReceiptSourcesModel>[0];
    const rows = realReceiptSourcesModel(snap, 'en', NOW);
    expect([rows[0].sub, rows[0].action?.kind]).toEqual(['not signed in', 'login']);
  });
  test('logged in but not synced yet: no last-sync time', () => {
    const snap = { ...base, receiptSources: { ...base.receiptSources, lidl: { status: 'ok', lastSync: null, receipts: 0 } } } as unknown as Parameters<typeof realReceiptSourcesModel>[0];
    expect(realReceiptSourcesModel(snap, 'en', NOW)[0]).toMatchObject({ status: 'signed in', sub: 'last sync — · 0 receipts' });
  });
});

test('Add bank: the demo marks ABN AMRO linked; a real database marks only banks with a live session', () => {
  expect(aspspList().filter((a) => a.linked).map((a) => a.id)).toEqual(['abnamro']);
  expect(aspspList([]).filter((a) => a.linked)).toEqual([]);
  expect(aspspList(['bunq']).filter((a) => a.linked).map((a) => a.id)).toEqual(['bunq']);
});

test('notifications (real): stored kinds and quiet hours over the defaults; previews are the static examples', () => {
  const snap = { quiet: { from: '23:00', to: '06:30' }, notificationKinds: { daily: false, contracts: true } } as unknown as Parameters<typeof realNotificationSettings>[0];
  const m = realNotificationSettings(snap, 'en');
  expect(m.quiet).toEqual({ from: '23:00', to: '06:30' });
  expect(Object.fromEntries(m.kinds.map((k) => [k.key, k.on]))).toEqual({ daily: false, fixed: true, payday: true, wishes: true, contracts: true, bank: true });
  expect(m.previews).toEqual(notificationSettingsModel('en').previews);
});

test('Sources E-mail row: the connected mailbox and its active senders, "Nothing yet" without a mailbox', async () => {
  const { db } = makeTestDb();
  const now = new Date('2026-10-04T08:00:00Z');
  const row = async (lang: 'en' | 'nl' | 'ar' = 'en') => sourceRows({ demo: false, lang, real: { snap: await loadSettingsSnapshot(db, now), needsReview: 0 } }).rows.find((r) => r.key === 'email')!;
  expect((await row()).sub).toBe('Nothing yet');
  expect((await row()).chip).toBeUndefined();
  await insertMailAccount(db, { provider: 'gmail_api', address: 'a@gmail.com', display: 'a', status: 'connected', secretRef: 's', createdAt: 't', lastSync: '2026-10-04T07:00:00Z' });
  for (let i = 0; i < 20; i++) await upsertSender(db, { addressPattern: `s${i}@x.nl`, displayName: `S${i}`, kindHint: null, status: 'active', seeded: 0 }, 't');
  await upsertSender(db, { addressPattern: 'p@x.nl', displayName: 'P', kindHint: null, status: 'proposed', seeded: 0 }, 't');
  expect((await row()).sub).toBe('Gmail · 20 senders');
  expect((await row()).chip).toBe('connected');
  expect((await row('nl')).sub).toBe('Gmail · 20 afzenders');
  expect((await row('ar')).sub).toBe('Gmail · ٢٠ مرسلًا');
  await db.delete(mailSenders).where(ne(mailSenders.addressPattern, 's0@x.nl'));
  expect((await row()).sub).toBe('Gmail · 1 sender');
  expect((await row('nl')).sub).toBe('Gmail · 1 afzender');
  expect((await row('ar')).sub).toBe('Gmail · مرسل واحد');
});

test('Sources: the demo is the prototype; real data shows connected only where connected, and the No-category count is the review count', async () => {
  const { rows, notPlaced } = sourceRows({ demo: true, lang: 'en' });
  expect(rows.map((r) => [r.key, r.label, r.chip, r.route])).toEqual([
    ['bank', 'Bank', 'connected', '/settings/sources/banks'], ['import', 'Statement import', undefined, '/settings/sources/import'],
    ['shops', 'Shop apps', 'connected', '/settings/sources/shops'], ['email', 'E-mail', 'connected', '/settings/sources/email'], ['scan', 'Scan', undefined, '/scan'],
  ]);
  expect(notPlaced).toEqual([{ label: 'No category yet', count: '4 transactions', route: '/money/transactions?review=1' }]);
  const { db } = makeTestDb();
  const real = sourceRows({ demo: false, lang: 'en', real: { snap: await loadSettingsSnapshot(db, new Date('2026-10-04T08:00:00Z')), needsReview: 0 } });
  expect(real.rows.map((r) => r.chip)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  expect(real.notPlaced).toEqual([]);
  const snap = await loadSettingsSnapshot(db, new Date('2026-10-04T08:00:00Z'));
  expect(sourceRows({ demo: false, lang: 'nl', real: { snap, needsReview: 3 } }).notPlaced).toEqual([{ label: 'Nog geen categorie', count: '3 transacties', route: '/money/transactions?review=1' }]);
});

test('Sources: a real user whose snapshot has not loaded sees real rows (blank subs, no chip), never demo text', () => {
  const { rows, notPlaced } = sourceRows({ demo: false, lang: 'en', real: undefined });
  expect(rows).toHaveLength(5);
  expect(rows.map((r) => [r.sub, r.chip])).toEqual([['', undefined], ['', undefined], ['', undefined], ['', undefined], ['', undefined]]);
  expect(notPlaced).toEqual([]);
});

// U6: the days in "You sign in at … N days" are the consent's days left.
test('a real bank detail carries the days left of its consent', () => {
  const { realBankDetail } = require('../settings/bankDetail') as typeof import('../settings/bankDetail');
  const connection = { id: 1, aspspName: 'ING', aspspCountry: 'NL', validUntil: '2026-12-12', status: 'active', lastSync: null, lastError: null, accounts: [] };
  const now = new Date('2026-09-13T12:00:00Z');
  expect(realBankDetail({ connection, goals: [], callsToday: 0 } as never, now, 'en').consentDays).toBe(90); // calendar days: 13 Sep to 12 Dec
  expect(realBankDetail({ connection: { ...connection, validUntil: '2026-09-01' }, goals: [], callsToday: 0 } as never, now, 'en').consentDays).toBe(0);
});

test('the receipts and connected counts translate: 1 receipt, N connected (nl, ar)', () => {
  const { connectedCount, photoReceiptsThisPeriod } = require('@/i18n/compose') as typeof import('@/i18n/compose');
  expect(connectedCount(1, 'nl')).toBe('1 verbonden');
  expect(connectedCount(2, 'ar')).toBe('٢ متصلة');
  expect(photoReceiptsThisPeriod(1, 'nl')).toBe('1 bon deze periode');
  expect(photoReceiptsThisPeriod(1, 'ar')).toBe('إيصال واحد في هذه الفترة');
});
