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
import { banksModel } from '../settings/banks';
import { aspspList } from '../settings/aspsps';
import { bankDetail } from '../settings/bankDetail';
import { mailModel, mailData } from '../settings/mail';
import { aiSettingsModel } from '../settings/ai';
import { backupModel } from '../settings/backup';
import { notificationSettingsModel, realNotificationSettings } from '../settings/notifications';
import { diagnosticsModel, logLines } from '../settings/diagnostics';
import { aboutModel } from '../settings/about';

test('hub rows follow the v2 order and mark server/telegram as demo-only', () => {
  const rows = hubRows({ demo: true, lang: 'nl' });
  expect(rows.map((r) => r.key)).toEqual(['server', 'banks', 'receipts', 'mail', 'ai', 'import', 'backup', 'sharing', 'reset', 'telegram', 'notifications', 'language', 'diagnostics', 'about']);
  expect(rows.filter((r) => r.demoOnly).map((r) => r.key)).toEqual(['server', 'telegram']);
});
test('outside demo the server and telegram rows are not listed', () => {
  const keys = hubRows({ demo: false, lang: 'nl' }).map((r) => r.key);
  expect(keys).not.toContain('server');
  expect(keys).not.toContain('telegram');
  expect(keys).toHaveLength(12);
});
test('hub row values match the prototype (nl)', () => {
  const byKey = Object.fromEntries(hubRows({ demo: true, lang: 'nl' }).map((r) => [r.key, r.value]));
  expect(byKey.server).toBe('verbonden · 42 ms');
  expect(byKey.banks).toBe('2 koppelingen · 1 verloopt');
  expect(byKey.receipts).toBe('Lidl ✓, AH ✓, Jumbo –');
  expect(byKey.mail).toBe('Gmail · 12 afzenders');
  expect(byKey.ai).toBe('DeepSeek');
  expect(byKey.import).toBe('CAMT');
  expect(byKey.backup).toBe('laatste: vandaag 14:02');
  expect(byKey.telegram).toBe('@kompas_mo_bot');
  expect(byKey.notifications).toBe('stil 22:00–07:00');
  expect(byKey.language).toBe('English, licht');
  expect(byKey.diagnostics).toBe('');
  expect(byKey.about).toBe('Kompas 0.1');
});
test('the Sharing row: the demo household of two, nothing yet outside it until there is one', () => {
  expect(hubRows({ demo: true, lang: 'en' }).find((r) => r.key === 'sharing')).toMatchObject({ value: '2 members', route: '/settings/household' });
  expect(hubRows({ demo: true, lang: 'nl' }).find((r) => r.key === 'sharing')!.value).toBe('2 personen');
});
test('hub rows translate to English', () => {
  const rows = hubRows({ demo: true, lang: 'en' });
  const server = rows.find((r) => r.key === 'server')!;
  expect(server.label).toBe('Server');
  expect(server.value).toBe('connected · 42 ms');
});

// fix-round-1: labels for ids that don't exist in i18n/nl.json (like a typo'd id) silently fall back to
// the raw id itself (t()'s `?? id` fallback) instead of failing loudly — assert every row's label in
// every language so a regression like that fails here instead of only showing up as a lowercase slug on
// screen. 'AI'/'Telegram' are proper nouns with no dict entry in any language (checked design/reference/
// {en,nl,ar}/settings.png — all three show the bare literal), so tr() passes them through unchanged.
// 'mail': task-3 review fix-round-1 — extract.mjs's id-dedup bug (fixed there) used to silently drop
// "E-mail"'s own string entry; design/strings.json's 'e-mail-2' id now carries it correctly in all three
// languages ("E-mail" capitalised en/nl, matching the prototype's literal DOM text; ar's
// 'البريد الإلكتروني' matching design/reference/ar/settings.png), so hooks/settings/mail.ts reads one id
// for every language instead of the old ar-only branch onto the unrelated 'e-mailadres' id.
const HUB_LABELS: Record<'nl' | 'en' | 'ar', Record<string, string>> = {
  nl: { server: 'Server', banks: 'Banken', receipts: 'Bonnen', mail: 'E-mail', ai: 'AI', import: 'Importeren', backup: 'Back-up', sharing: 'Delen', reset: 'Gegevens wissen', telegram: 'Telegram', notifications: 'Meldingen', language: 'Taal & thema', diagnostics: 'Diagnose', about: 'Over' },
  en: { server: 'Server', banks: 'Banks', receipts: 'Receipts', mail: 'E-mail', ai: 'AI', import: 'Import', backup: 'Backup', sharing: 'Sharing', reset: 'Reset data', telegram: 'Telegram', notifications: 'Notifications', language: 'Language & theme', diagnostics: 'Diagnostics', about: 'About' },
  ar: { server: 'الخادم', banks: 'البنوك', receipts: 'الإيصالات', mail: 'البريد الإلكتروني', ai: 'AI', import: 'استيراد', backup: 'النسخ الاحتياطي', sharing: 'المشاركة', reset: 'مسح البيانات', telegram: 'Telegram', notifications: 'الإشعارات', language: 'اللغة والمظهر', diagnostics: 'التشخيص', about: 'حول' },
};
test.each(['nl', 'en', 'ar'] as const)('every hub row has a real label, not its raw id (%s)', (lang) => {
  const byKey = Object.fromEntries(hubRows({ demo: true, lang }).map((r) => [r.key, r.label]));
  expect(byKey).toEqual(HUB_LABELS[lang]);
});

test('banks summary and the three connections (ABN AMRO, bunq, CAMT import)', () => {
  const m = banksModel('nl');
  expect(m.summary).toBe('2 koppelingen · 3 rekeningen');
  expect(m.connections.map((c) => c.name)).toEqual(['ABN AMRO', 'bunq', 'Geïmporteerd (CAMT)']);
  expect(m.connections[0].status).toEqual({ label: 'verbonden', tone: 'fine' });
  expect(m.connections[1].status).toEqual({ label: 'verloopt over 3 dagen', tone: 'tight' });
  expect(m.connections[2].status).toBeUndefined();
  expect(m.connections[2].route).toBeNull();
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
  expect([m.activeMeta, m.chips.active, m.chips.proposed, m.chips.blocked, m.more]).toEqual(['12 actief', 'Actief · 12', 'Voorgesteld · 2', 'Geblokkeerd · 1', '… 7 meer']);
  expect(m.senders.map((s) => s.name)).toEqual(['bol.com', 'Klarna', 'Coolblue', 'Netflix', 'Tikkie']);
  // Identical to the prototype's own dictionary entries in every language.
  for (const lang of ['en', 'nl', 'ar'] as const) {
    const l = mailModel(lang, mailData(true, lang));
    expect([l.activeMeta, l.chips.active, l.chips.proposed, l.chips.blocked, l.more]).toEqual(
      [t('12-active', lang), t('active-12', lang), t('proposed-2', lang), t('blocked-1', lang), t('7-more', lang)],
    );
  }
});

test('mail (real): no mailbox or sender rows outside demo, zero counts, no "more" row', () => {
  const m = mailModel('en', mailData(false, 'en'));
  expect([m.mailboxes, m.senders, m.more]).toEqual([[], [], null]);
  expect([m.activeMeta, m.chips.active, m.chips.proposed, m.chips.blocked]).toEqual(['0 active', 'Active · 0', 'Proposed · 0', 'Blocked · 0']);
});

test('mail counts compose for any number, with the Arabic 3-10 plural', () => {
  const senders = Array.from({ length: 8 }, (_, i) => ({ name: `S${i}`, status: 'active' as const }));
  const en = mailModel('en', { mailboxes: [], senders, proposed: 0 });
  expect([en.activeMeta, en.more]).toEqual(['8 active', '… 3 more']);
  const ar = mailModel('ar', { mailboxes: [], senders, proposed: 0 });
  expect([ar.activeMeta, ar.more]).toEqual(['٨ نشطة', '… ٣ أخرى']);
  expect(mailModel('ar', { mailboxes: [], senders: [...senders, ...senders], proposed: 0 }).activeMeta).toBe('١٦ نشطًا');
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
    expect(rows.map((r) => r.sub).slice(0, 3)).toEqual(['not signed in', 'not signed in', 'store receipts and online orders']);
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
      ['Jumbo', null, 'kassabonnen en online bestellingen', 'login'], ['Foto', 'altijd aan', 'scan met de camera · 3 bonnen deze periode', null],
      ['E-mail', null, 'bestellingen van goedgekeurde afzenders', 'manage'],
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
    expect(nl[4]).toMatchObject({ status: 'verbonden', sub: 'bestellingen van goedgekeurde afzenders · 4 deze periode', action: { kind: 'manage' } });
    const en = realReceiptSourcesModel(snap, 'en', NOW);
    expect([en[0].sub, en[1].sub, en[1].status, en[4].sub]).toEqual(['last sync 13:58 · 12 receipts', 'last sync 5 Sep · 1 receipt', 'error', 'orders from approved senders · 4 this period']);
    const ar = realReceiptSourcesModel(snap, 'ar', NOW);
    expect([ar[0].sub, ar[1].sub, ar[4].sub]).toEqual(['آخر مزامنة ١٣:٥٨ · ١٢ إيصالًا', 'آخر مزامنة ٥ سبتمبر · إيصال واحد', 'طلبات من مرسلين معتمدين · ٤ هذه الفترة']);
  });
  // Phase 9: Jumbo logged in reads like the other stores; logged out it keeps the prototype's "kassabonnen en online bestellingen".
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

test('hub E-mail row: the connected mailbox and its active senders, "Nothing yet" without a mailbox', async () => {
  const { db } = makeTestDb();
  const now = new Date('2026-10-04T08:00:00Z');
  const row = async (lang: 'en' | 'nl' | 'ar' = 'en') => hubRows({ demo: false, lang, real: { snap: await loadSettingsSnapshot(db, now), themeMode: 'light', now, version: '1' } }).find((r) => r.key === 'mail')!.value;
  expect(await row()).toBe('Nothing yet');
  await insertMailAccount(db, { provider: 'gmail_api', address: 'a@gmail.com', display: 'a', status: 'connected', secretRef: 's', createdAt: 't' });
  for (let i = 0; i < 20; i++) await upsertSender(db, { addressPattern: `s${i}@x.nl`, displayName: `S${i}`, kindHint: null, status: 'active', seeded: 0 }, 't');
  await upsertSender(db, { addressPattern: 'p@x.nl', displayName: 'P', kindHint: null, status: 'proposed', seeded: 0 }, 't');
  expect(await row()).toBe('Gmail · 20 senders');
  expect(await row('nl')).toBe('Gmail · 20 afzenders');
  expect(await row('ar')).toBe('Gmail · ٢٠ مرسلًا');
  await db.delete(mailSenders).where(ne(mailSenders.addressPattern, 's0@x.nl'));
  expect(await row()).toBe('Gmail · 1 sender');
  expect(await row('nl')).toBe('Gmail · 1 afzender');
  expect(await row('ar')).toBe('Gmail · مرسل واحد');
});

// U6: the days in "You sign in at … N days" are the consent's days left.
test('a real bank detail carries the days left of its consent', () => {
  const { realBankDetail } = require('../settings/bankDetail') as typeof import('../settings/bankDetail');
  const connection = { id: 1, aspspName: 'ING', aspspCountry: 'NL', validUntil: '2026-12-12', status: 'active', lastSync: null, lastError: null, accounts: [] };
  const now = new Date('2026-09-13T12:00:00Z');
  expect(realBankDetail({ connection, goals: [], callsToday: 0 } as never, now, 'en').consentDays).toBe(91);
  expect(realBankDetail({ connection: { ...connection, validUntil: '2026-09-01' }, goals: [], callsToday: 0 } as never, now, 'en').consentDays).toBe(0);
});
