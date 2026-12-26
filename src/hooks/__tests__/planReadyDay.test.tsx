import { act, fireEvent, render } from '@testing-library/react-native';
import { goals, wishlist } from '@/data/schema';
import { loadAffordFacts } from '@/data/repos/afford';
import { listWishlist } from '@/data/repos/wishlist';
import { affordView } from '@/engine/afford';
import { Afford } from '@/components/sheets/Afford';
import { Sheet } from '@/components/Sheet';
import { runTool } from '@/integrations/llm/tools';
import '@/integrations/llm/tools/read';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { affordHome, at, type AffordHome } from '@/test-utils/affordHome';
import { withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { wishStatus } from '../affordLines';
import { useAffordView } from '../useAfford';

// Clarity C7, C-72: the thing with a saving plan is the same thing in Wishes, on the sheet and for the Assistant, found by its name and its price.
const READY = '2027-03-24';
const mockBuy = jest.fn(async (_v: unknown) => ({ id: 1, wasWish: true, plan: null })), mockWish = jest.fn(async (_v: unknown) => 1);
jest.mock('@/hooks/usePlanWrites', () => ({
  useSaveAffordWish: () => ({ mutateAsync: mockWish }), useSavePlannedWish: () => ({ mutateAsync: mockWish }), useBuy: () => ({ mutateAsync: mockBuy }), useUndoBought: () => ({ mutateAsync: jest.fn() }),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/services/sync/appSync', () => ({ runAppSync: jest.fn() }));
jest.mock('@/hooks/useAfford', () => ({ ...jest.requireActual('@/hooks/useAfford'), useAffordView: jest.fn() }));
jest.mock('@/lib/clock', () => { const NOW = new Date('2027-03-24T12:00:00+01:00'); return { ...jest.requireActual('@/lib/clock'), useClock: () => NOW }; });

/** Rent 2.300; six parts for a weekend in Rome of 2.000 are put aside, and 24 March is its ready day: 4.670 there, 370 left. 4.670 - 2.000 - 2.300 - 370 = 0. */
async function rome(): Promise<AffordHome> {
  const h = await affordHome({ balance: 467000, read: 0 });
  await h.paid('2027-02-24', READY);
  await h.cost('Huur', 230000, 1, {}, '2027-03-01');
  await h.db.insert(goals).values({ label: 'Weekend in Rome', targetCents: 200000, monthlyContributionCents: 33400, startsOn: '2026-10-24', deadline: READY, active: 1 });
  await h.db.insert(wishlist).values({ label: 'Weekend in Rome', amountCents: 200000, goalId: 1, fitsOn: READY, createdAt: '2026-10-14T10:00:00.000Z', decideAfter: READY, status: 'parked' });
  await h.fresh(READY);
  return h;
}
const view = async (h: AffordHome) => affordView(await loadAffordFacts(h.db, at(READY)), null);
async function sheet(h: AffordHome, label: string, amountText: string) {
  const v = await view(h);
  (useAffordView as jest.Mock).mockReturnValue({ status: 'ready', view: v, split: null, retry: jest.fn() });
  return render(withQueryClient(withSafeArea(<Sheet onClose={() => undefined} instant><Afford label={label} amountText={amountText} /></Sheet>)));
}
const assistant = async (h: AffordHome, label: string | undefined, cents: number) => {
  const r = await runTool('check_purchase', JSON.stringify({ amount_cents: cents, label }), { db: h.db, now: at(READY), payday: 24, lang: 'nl', salaryDates: ['2027-02-24', READY] });
  if (!r.ok) throw new Error(r.error);
  return JSON.parse(r.json) as { answer: string; sum: { left_cents: number; this_cents: number } };
};
beforeEach(() => { jest.clearAllMocks(); useSession.setState({ lang: 'en', demo: false, state: null }); useOverlay.setState({ sheet: { id: 'afford' }, toast: null }); });

test('on its ready day all three say yes', async () => {
  const h = await rome(), v = await view(h);
  if (!v.ready) throw new Error(v.missing);
  expect(wishStatus((await listWishlist(h.db))[0], v, 'en')).toMatchObject({ text: 'Fits now' });
  for (const name of ['Weekend in Rome', 'rome', ' weekend Rome ']) {
    const r = await sheet(h, name, '2000');
    expect([name, !!r.queryByText('Yes, you can.')]).toEqual([name, true]);
    await r.unmount();
    expect(await assistant(h, name, 200000)).toMatchObject({ answer: 'yes', sum: { left_cents: 37000, this_cents: 0 } });
  }
  expect((await assistant(h, 'Rome', 203900)).sum).toMatchObject({ left_cents: 37000, this_cents: 3900 }); // within 2 % it is the same thing: 39 is not put aside
});

test('"I bought it" is then the wish itself: its plan ends with it, and it is not saved a second time', async () => {
  const r = await sheet(await rome(), 'Rome', '2000');
  expect(r.queryByText('Save as wish')).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('I bought it')); });
  expect(mockBuy.mock.calls).toEqual([[{ label: 'Rome', amountCents: 200000, yourCents: null, goalId: 1 }]]);
});

test('another name, no name or another price is another thing: what is put aside is not for it', async () => {
  const h = await rome();
  for (const [name, cents] of [['Weekend in Paris', 200000], [undefined, 200000], ['Rome', 205000], ['Rome', 190000]] as const) expect([name, cents, (await assistant(h, name, cents)).answer]).toEqual([name, cents, 'no']);
  expect((await sheet(h, 'Weekend in Paris', '2000')).queryByText('Yes, you can.')).toBeNull();
});
