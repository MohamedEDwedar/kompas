import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { createList } from '@/data/repos/shopping';
import { listSplits } from '@/data/repos/split';
import { categories, commitments, shareOutbox, shareSplits } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import type { NoDebt } from '@/sharing/debt';
import { addMember, createHouseholdRow } from '@/sharing/repo';
import type { ShareTarget } from '@/sharing/shareTarget';
import { useOverlay } from '@/state/overlay';
import { useSession, type Lang } from '@/state/session';
import { settleQueries, testQueryClient, withQueryClient } from '@/test-utils/query';
import { SharedSwitchRow } from '../SharedSwitchRow';

// Clarity C8: the one Shared switch, against a real database: what it says, what a tap writes, and what it asks before it stops.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ get: async () => null, set: async () => undefined, delete: async () => undefined }) }));
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), getClock: () => () => new Date('2026-10-04T10:00:00.000Z') }));
let mockJoint: NoDebt | null = null;
jest.mock('@/sharing/debt', () => ({ noDebtRule: async () => () => mockJoint }));

const NOW = new Date('2026-10-04T10:00:00.000Z');
const ME = 'a'.repeat(32), SARA = 'b'.repeat(32), CAS = 'c'.repeat(32);
const member = (id: string, name: string, day: string) => addMember(mockDb, { id, name, color: 'vers', publicKey: 'x', joinedAt: `2026-09-${day}T00:00:00.000Z` });
let tx: number;
beforeEach(async () => {
  mockDb = makeTestDb().db;
  mockJoint = null;
  useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  await seedTaxonomy(mockDb);
  await createHouseholdRow(mockDb, { name: 'Thuis', myMemberId: ME, now: NOW });
  await member(ME, 'Mohamed', '01'); await member(SARA, 'Sara', '02');
  const accountId = await upsertAccount(mockDb, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const categoryId = (await mockDb.select().from(categories).where(eq(categories.key, 'boodschappen')))[0].id;
  [tx] = (await insertTransactions(mockDb, [{ accountId, bookingDate: '2026-10-02', amountCents: -6742, currency: 'EUR', descriptionRaw: 'BEA, Betaalpas Albert Heijn,PAS123', merchantKey: 'name:albert heijn', displayName: 'Albert Heijn', categoryId, source: 'camt', dedupeHash: 'h1', needsReview: 0, createdAt: 't' }])).inserted;
});
afterEach(() => useOverlay.getState().hideToast());
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null }));

const client = testQueryClient();
async function show(target: ShareTarget, label = 'Albert Heijn') {
  client.clear();
  const r = await render(withQueryClient(<SharedSwitchRow target={target} label={label} />, client));
  await settleQueries(client);
  return r;
}
const payment = (): ShareTarget => ({ kind: 'transaction', id: tx });
const flip = async (r: Awaited<ReturnType<typeof show>>, times = 1) => { const s = r.getByRole('switch'); await act(async () => { for (let i = 0; i < times; i++) fireEvent.press(s); }); };
type Asked = { id: string; props: { title: string; lead?: string; body: string; actions: { label: string; autofocus?: boolean; onPress: () => void }[] } };
const asked = async () => { await waitFor(() => expect(useOverlay.getState().dialog).not.toBeNull()); return useOverlay.getState().dialog as unknown as Asked; };

test('off, and on: it is shared at half, the sheet opens on that, and two quick taps share it once', async () => {
  const r = await show(payment());
  expect(r.getByText('Only you see this')).toBeTruthy();
  expect(r.queryByText('Change the split')).toBeNull();
  await flip(r, 2);
  await waitFor(() => expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-split-purchase', props: { purchase: { label: 'Albert Heijn', amountCents: 6742, current: { mode: 'equal' } } } }));
  expect(await listSplits(mockDb)).toHaveLength(1);
  await waitFor(() => expect(r.getByText('Your share €33.71 · 50 / 50')).toBeTruthy());
  expect(r.getByText('⁨Sara⁩ sees the shop, amount, day and category. Not what is on the receipt.')).toBeTruthy();
  expect(r.getByRole('switch').props.accessibilityHint).toBe('Your share €33.71 · 50 / 50'); // a screen reader hears it too
  useOverlay.setState({ sheet: null });
  await fireEvent.press(r.getByText('Change the split'));
  expect(useOverlay.getState().sheet?.id).toBe('share-split-purchase');
});

test('a payment that stops asks first, and says what the balance becomes; only Stop sharing stops it', async () => {
  const r = await show(payment());
  await flip(r);
  await waitFor(() => expect(r.getByText('Change the split')).toBeTruthy());
  await flip(r);
  const d = await asked();
  expect([d.id, d.props.title, d.props.lead, d.props.body]).toEqual(['share-stop-purchase', 'Stop sharing ⁨Albert Heijn⁩?', "Then you're even", 'The whole amount counts for you again, from today.']);
  expect(d.props.actions.map((a) => [a.label, !!a.autofocus])).toEqual([['Cancel', true], ['Stop sharing', false]]);
  expect(await listSplits(mockDb)).toHaveLength(1);
  await act(async () => { d.props.actions[1].onPress(); });
  await waitFor(() => expect(r.getByText('Only you see this')).toBeTruthy());
  expect(useOverlay.getState().toast?.text).toBe('Sharing stopped');
});

test('a fixed cost: Sara sees its name, the sheet has its terms, and it asks before it stops', async () => {
  const categoryId = (await mockDb.select().from(categories).where(eq(categories.key, 'wonen')))[0].id;
  const [{ id }] = await mockDb.insert(commitments).values({ label: 'Rent', amountCents: 99000, cadence: 'monthly', dueDay: 1, categoryId, confirmed: 1, active: 1 }).returning({ id: commitments.id });
  const r = await show({ kind: 'commitment', id }, 'Rent');
  await flip(r);
  await waitFor(() => expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-split', props: { cost: { label: 'Rent', amountCents: 99000 } } }));
  await waitFor(() => expect(r.getByText('⁨Sara⁩ sees the name, amount, day and category.')).toBeTruthy());
  await flip(r);
  const d = await asked();
  expect([d.id, d.props.title, d.props.lead]).toEqual(['share-stop', 'Stop sharing ⁨Rent⁩?', undefined]);
});

test('a fixed cost that Sara shares already: asked before it is shared; Cancel shares nothing, Share both does, and from then on it is not asked', async () => {
  const categoryId = (await mockDb.select().from(categories).where(eq(categories.key, 'wonen')))[0].id;
  const [{ id }] = await mockDb.insert(commitments).values({ label: 'Rent', amountCents: 99000, cadence: 'monthly', dueDay: 1, categoryId, confirmed: 1, active: 1 }).returning({ id: commitments.id });
  await mockDb.insert(shareSplits).values({ shareId: 's1', kind: 'commitment', label: 'Flat', amountCents: 99000, payerId: SARA, mode: 'equal', since: '2026-09-24', cadence: 'monthly', dueDay: 2, categoryKey: 'wonen', updatedAt: 't' });
  const r = await show({ kind: 'commitment', id }, 'Rent');
  await flip(r, 2);
  const d = await asked();
  expect([d.id, d.props.title, d.props.body]).toEqual(['share-twice', '⁨Sara⁩ shares Flat already', 'Is it the same cost? Then take yours out of your plan: your part of it counts already.']);
  expect(d.props.actions.map((a) => [a.label, !!a.autofocus])).toEqual([['Cancel', true], ['Share both', false]]);
  await act(async () => { d.props.actions[0].onPress(); });
  expect([await listSplits(mockDb), useOverlay.getState().dialog]).toEqual([[expect.objectContaining({ payerId: SARA })], null]);
  await flip(r);
  const again = await asked();
  await act(async () => { again.props.actions[1].onPress(); });
  await waitFor(() => expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-split', props: { cost: { label: 'Rent', amountCents: 99000 } } }));
  expect((await listSplits(mockDb)).map((s) => s.payerId)).toEqual([SARA, ME]);
});

test('a list: what comes in return, the first one is shared alone, and off she keeps only what was sent', async () => {
  const id = await createList(mockDb, { name: 'Week', rhythm: 'week', startsOn: '2026-09-28', endsOn: '2026-10-04', stores: ['ah'] }, NOW);
  const r = await show({ kind: 'list', id }, 'Week');
  expect(r.getByText('If ⁨Sara⁩ shares all lists, those come to this phone too.')).toBeTruthy();
  await flip(r);
  await waitFor(() => expect(r.getByText('⁨Sara⁩ sees and edits this list')).toBeTruthy());
  expect([useOverlay.getState().toast?.text, useOverlay.getState().sheet]).toEqual(['Only this list is shared', null]);
  await flip(r);
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('Sharing stopped')); // it still waited here
  await waitFor(() => expect(r.getByText('Only you see this')).toBeTruthy());
  await flip(r);
  await waitFor(() => expect(r.getByRole('switch').props.accessibilityState.checked).toBe(true));
  await mockDb.delete(shareOutbox); // a file took it along
  await flip(r);
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('⁨Sara⁩ keeps what was already sent.'));
});

test('with three members it is the household that sees it', async () => {
  await member(CAS, 'Cas', '03');
  const r = await show(payment());
  await flip(r);
  await waitFor(() => expect(r.getByText('The household sees the shop, amount, day and category. Not what is on the receipt.')).toBeTruthy());
  expect(r.getByText('Your share €22.48 · 33 / 33 / 33')).toBeTruthy();
});

test('no household and what cannot be shared: nothing; what the joint account paid says so where the switch would be', async () => {
  const r = await show({ kind: 'transaction', id: 999 });
  expect(r.toJSON()).toBeNull();
  await r.unmount();
  mockJoint = 'joint';
  const j = await show(payment());
  expect(j.getByText('Paid from the joint account')).toBeTruthy();
  expect(j.getByText('Nobody owes anything for this.')).toBeTruthy();
  expect(j.queryByRole('switch')).toBeNull();
});

test.each<[Lang, string, string]>([['nl', 'Jouw deel € 33,71 · 50 / 50', '⁨Sara⁩ ziet de winkel, het bedrag, de dag en de categorie. Niet wat er op de bon staat.'], ['ar', 'حصتك', 'يظهر لدى ⁨Sara⁩ المتجر والمبلغ واليوم والفئة، دون ما في الإيصال.']])('%s: the frame of the demo', async (lang, share, sees) => {
  useSession.setState({ lang, demo: true, state: 'split' });
  const r = await show(payment());
  expect(r.getByText(new RegExp(share))).toBeTruthy();
  expect(r.getByText(sees)).toBeTruthy();
});
