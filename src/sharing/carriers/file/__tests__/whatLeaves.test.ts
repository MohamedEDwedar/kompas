import { ensurePurchaseForTransaction } from '@/data/repos/purchases';
import { addItem, createList } from '@/data/repos/shopping';
import { recordSettlement, refundSplit } from '@/data/repos/split';
import { categoryIdByKey } from '@/data/repos/categories';
import { commitments, receiptItems, receipts, transactions } from '@/data/schema';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { eq } from 'drizzle-orm';
import { decodeBatch } from '../../../batch';
import { loadKeys } from '../../../household';
import type { ChangeRecord } from '../../../records';
import { getHousehold, setSharedType } from '../../../repo';
import { setShared, type ShareTarget } from '../../../shareTarget';
import { bankRow, NOW, on, outbox, twoPhones, type Phone } from '../../../testHelpers';
import { exportChanges } from '..';
import { splitFrames } from '../receive';

// Clarity C8, table 4b of the plan: what leaves the phone, for each thing that can be shared. Read where it leaves: the outbox (a folder), and the file
// the owner sends, taken apart with the household's key. Every field is named here, so a new one has to be put in this table on purpose.
const mockFiles = new Map<string, Uint8Array>();
jest.mock('expo-file-system', () => {
  const uriOf = (p: any[]) => p.map((x) => (typeof x === 'string' ? x : x.uri)).join('/').replace(/([^:])\/+/g, '$1/');
  class File {
    uri: string;
    constructor(...p: any[]) { this.uri = uriOf(p); }
    write(b: Uint8Array) { mockFiles.set(this.uri, b.slice()); }
    async bytes() { const b = mockFiles.get(this.uri); if (!b) throw new Error('missing'); return b.slice(); }
  }
  class Directory { uri: string; exists = true; constructor(...p: any[]) { this.uri = uriOf(p); } create() {} }
  return { File, Directory, Paths: { cache: { uri: 'mem:///cache' } } };
});
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(async () => {}) }));
jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('../../../testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('../../../testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('../../../testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

const IBAN = 'NL00TEST0000000077';
/** Nothing of these may be in a record, whatever is shared. */
const SECRETS = [IBAN, 'raw bank text', 'Oat milk', 'Hidden', 'photo.jpg', 'ORDER-77', 'Person', 'transactionId', 'receiptId', 'attachedId'];
type Fields = Record<string, unknown>;
/** The records as `type: { field: value }`, one for each thing, the roster left out. */
function folded(records: ChangeRecord[]): [string, Fields][] {
  const out = new Map<string, [string, Fields]>();
  for (const r of records) {
    if (r.entity.type === 'member') continue;
    const key = `${r.entity.type}:${r.entity.shareId}`;
    (out.get(key) ?? out.set(key, [r.entity.type, {}]).get(key)!)[1][r.field] = r.value;
  }
  return [...out.values()];
}
async function leaves(p: Phone): Promise<[string, Fields][]> {
  const box = (await outbox(p.db)).map((r) => JSON.parse(r.record) as ChangeRecord);
  const file = (await on(p, () => exportChanges(p.db, NOW, async () => {})))!;
  const h = (await getHousehold(p.db))!, keys = await on(p, () => loadKeys(p.db));
  const sent = splitFrames(mockFiles.get(file.uri)!)!.batches.flatMap((b) => { const d = decodeBatch(b, keys, h.id); if ('error' in d) throw new Error(d.error); return d.records; });
  for (const secret of SECRETS) expect([secret, JSON.stringify([box, sent]).includes(secret)]).toEqual([secret, false]);
  const inFile = folded(sent);
  for (const x of folded(box)) expect(inFile).toContainEqual(x); // the outbox holds no more than the file, and the file is compared field by field
  return inFile;
}
const share = (p: Phone, t: ShareTarget) => on(p, () => setShared(p.db, t, true, {}, NOW));
/** The bank row of a payment by card, with everything around it that must stay here; `BY_ACCOUNT`: a transfer. */
const payment = (p: Phone, o: Partial<typeof transactions.$inferInsert> = {}) =>
  bankRow(p, { day: '2026-10-02', cents: -9000, category: CATEGORY_KEY.groceries, descriptionRaw: 'BEA, Betaalpas Shop,PAS123 raw bank text', externalRef: 'ORDER-77', ...o });
const BY_ACCOUNT = { counterpartyIban: IBAN, descriptionRaw: 'raw bank text' };
const scanned = async (p: Phone, transactionId: number | null) => {
  const [{ id }] = await p.db.insert(receipts).values({ source: 'photo', merchant: 'Shop', purchasedAt: '2026-10-02T17:12:00', totalCents: 9000, status: 'confirmed', transactionId, imagePath: 'photo.jpg', createdAt: 't' }).returning({ id: receipts.id });
  await p.db.insert(receiptItems).values({ receiptId: id, name: 'Oat milk', lineTotalCents: 9000 });
  return id;
};
const PURCHASE = (A: string, B: string, o: Fields = {}): [string, Fields] => ['split', {
  _created: true, kind: 'purchase', label: 'Shop', amountCents: 9000, payerId: A, mode: 'equal', percents: null, shares: { [A]: 4500, [B]: 4500 }, purchaseShareId: expect.stringMatching(/^[0-9a-f]{32}$/),
  since: '2026-10-02', until: null, cadence: null, dueDay: null, dueMonth: null, categoryKey: CATEGORY_KEY.groceries, ...o,
}];

test('a payment: its label, amount, day, parts and category; not the account, the bank\'s text or the lines of its receipt', async () => {
  const { a, A, B } = await twoPhones();
  const id = await payment(a);
  await scanned(a, id);
  await share(a, { kind: 'transaction', id });
  expect(await leaves(a)).toEqual([PURCHASE(A, B)]);
});

test('a payment to a private person is "Payment" (P-7), on the purchase it hangs on too; a business that was paid by transfer has its name', async () => {
  const { a, A, B } = await twoPhones();
  const person = { ...BY_ACCOUNT, displayName: 'J. Person', merchantKey: `iban:${IBAN}` };
  await share(a, { kind: 'transaction', id: await payment(a, person) });
  expect(await leaves(a)).toEqual([PURCHASE(A, B, { label: 'Payment' })]);
  const named = await payment(a, { ...BY_ACCOUNT, displayName: 'J. Person', merchantKey: 'name:J. PERSON', descriptionRaw: 'Naam: J. Person   Omschrijving: raw bank text' });
  await on(a, () => ensurePurchaseForTransaction(a.db, named, NOW));
  await share(a, { kind: 'transaction', id: named });
  await share(a, { kind: 'transaction', id: await payment(a, { ...BY_ACCOUNT, displayName: 'Garage B.V.', merchantKey: `iban:${IBAN}` }) });
  expect((await leaves(a)).map(([, f]) => f.label)).toEqual(['Payment', 'Payment', 'Garage B.V.']);
});

test('a receipt that has no debit yet: the same fields and no line, also with the Receipts switch on', async () => {
  const { a, A, B } = await twoPhones();
  await on(a, () => setSharedType(a.db, 'purchase', true));
  await share(a, { kind: 'receipt', id: await scanned(a, null) });
  expect(await leaves(a)).toEqual([PURCHASE(A, B, { categoryKey: null })]);
});

test('money back for a shared payment: one entry with the parts that change, and nothing of the credit', async () => {
  const { a, A, B } = await twoPhones();
  const id = await payment(a);
  await share(a, { kind: 'transaction', id });
  await on(a, () => refundSplit(a.db, { transactionId: id }, { cents: 4000, day: '2026-10-04' }, NOW));
  expect(await leaves(a)).toEqual([PURCHASE(A, B), PURCHASE(A, B, { kind: 'correction', amountCents: -4000, shares: { [A]: -2000, [B]: -2000 }, since: '2026-10-04' })]);
});

test('a fixed cost: its name, amount, days, division and category; not its notes, provider or contract', async () => {
  const { a, A } = await twoPhones();
  const [{ id }] = await a.db.insert(commitments).values({
    label: 'Rent', amountCents: 99000, cadence: 'monthly', dueDay: 24, categoryId: (await categoryIdByKey(a.db, CATEGORY_KEY.housing))!, confirmed: 1, active: 1, notes: 'Hidden', provider: 'Hidden', merchantKey: `iban:${IBAN}`,
  }).returning({ id: commitments.id });
  await share(a, { kind: 'commitment', id });
  expect(await leaves(a)).toEqual([['split', {
    _created: true, kind: 'commitment', label: 'Rent', amountCents: 99000, payerId: A, mode: 'equal', percents: null, shares: null, purchaseShareId: null,
    since: '2026-10-04', until: null, cadence: 'monthly', dueDay: 24, dueMonth: null, categoryKey: CATEGORY_KEY.housing,
  }]]);
});

test('one list: that list and its items; not the shops, a Private item, another list, an old list or one made later', async () => {
  const { a } = await twoPhones();
  const list = (name: string) => on(a, () => createList(a.db, { name, rhythm: 'week', startsOn: '2026-09-28', endsOn: '2026-10-04', stores: ['Hidden'] }, NOW));
  const add = (listId: number, text: string, priv = false) => on(a, () => addItem(a.db, { listId, text, productId: null, qty: 2, origin: 'typed', private: priv }, NOW));
  const party = await list('Party');
  await add(await list('Hidden'), 'Hidden');
  await add(party, 'Balloons');
  await add(party, 'Hidden', true);
  await share(a, { kind: 'list', id: party });
  await add(await list('Hidden later'), 'Hidden');
  const out = await leaves(a);
  const listShareId = expect.stringMatching(/^[0-9a-f]{32}$/);
  expect(out).toEqual([
    ['list', { _created: true, name: 'Party', rhythm: 'week', startsOn: '2026-09-28', endsOn: '2026-10-04', status: 'open', chosenPlan: null, shoppingDay: null }],
    ['listItem', { _created: true, listShareId, text: 'Balloons', productName: null, qty: 2, unit: null, always: 0, checked: 0, checkedAt: null, origin: 'typed', sort: 0 }],
  ]);
});

test('a settle-up: who, whom, how much and when; not the credit or the account it came from', async () => {
  const { a, A, B } = await twoPhones();
  const credit = await payment(a, { ...BY_ACCOUNT, amountCents: 5000, bookingDate: '2026-10-03', categoryId: null, counterpartyName: 'J. Person', merchantKey: `iban:${IBAN}` });
  expect(await on(a, () => recordSettlement(a.db, { fromId: B, toId: A, amountCents: 5000, day: '2026-10-03', transactionId: credit }, NOW))).not.toBeNull();
  expect((await a.db.select().from(transactions).where(eq(transactions.id, credit)))[0].counterpartyIban).toBe(IBAN);
  expect(await leaves(a)).toEqual([['settle', { _created: true, fromId: B, toId: A, amountCents: 5000, day: '2026-10-03' }]]);
});
