import { act, fireEvent, render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { arText, digitAfterDot, rtlParts } from '@/test-utils/arabic';
import { useOverlay } from '@/state/overlay';
import { useSession, type Lang } from '@/state/session';
import { withSafeArea } from '@/test-utils/safeArea';
import { Sheet } from '../../Sheet';
import { ItemPrices, ItemPricesDiffer } from '../ItemPrices';
import { PlanChooser } from '../PlanChooser';

// Shopping list Task 17: the price sheets (the demo frames): every quote of one item, where the sources disagree, the three plans.
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  return { ...actual, useClock: () => actual.demoClock() };
});

beforeEach(() => {
  useSession.setState({ lang: 'en', demo: true, state: null, theme: 'light' });
  useOverlay.setState({ sheet: null, toast: null });
});
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null }));

const settle = (ms = 40) => act(async () => { await new Promise((done) => setTimeout(done, ms)); });
async function mount(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  const r = await render(<QueryClientProvider client={client}>{withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{ui}</Sheet>)}</QueryClientProvider>);
  await settle();
  return r;
}

describe('ItemPrices (Kipfilet)', () => {
  test('every store with its sources, offer, agreement and dates; the alternative is listed, faded and not counted', async () => {
    const r = await mount(<ItemPrices />);
    for (const s of ['Kipfilet 600 g', 'Cheapest now: Albert Heijn with the offer', 'Albert Heijn', 'Lidl', 'Jumbo', '25 % off', 'confirmed', '€4.87', '€5.99', '€6.29',
      'Kipfilet 600 g · app €6.49 · file €6.49 · offer until 20 Sep', 'Kipfilet 600 g · price file 12 Sep', 'Other products found', 'alternative?', 'Kipfilet 500 g · not counted: other size', '€5.29',
      'Two sources agreeing within 1 cent count as confirmed. Otherwise the freshest shop source wins.', 'Close']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    expect(r.getAllByLabelText('Shop app').length).toBeGreaterThan(0);
    expect(r.getAllByLabelText('Price file').length).toBeGreaterThan(2);
    expect(r.getByText('Kipfilet 600 g · app €6.49 · file €6.49 · offer until 20 Sep')).toBeTruthy();
  });

  test('Edit item opens the item sheet for this item', async () => {
    const r = await mount(<ItemPrices />);
    await act(async () => { fireEvent.press(r.getByText('Edit item')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'list-item', props: { itemId: 4 } });
  });

  test('the store whose app could not be reached says so', async () => {
    const r = await mount(<ItemPrices />);
    expect(r.getAllByText(/app not reachable/).length).toBe(1); // Jumbo: the check named its app as down
  });
});

describe('ItemPricesDiffer (Eieren)', () => {
  test('the sources disagree: each one with its price and date, the app counts', async () => {
    const r = await mount(<ItemPricesDiffer />);
    for (const s of ['Eieren 10 stuks', 'Sources disagree for Albert Heijn: the freshest shop source is used', 'prices differ', 'counted: app', 'Shop app', 'Price file', 'today', '12 Sep', 'Eieren 10 stuks', 'Eieren 10 stuks · price file 12 Sep', '€2.89', '€2.85', '€2.49', '€2.79']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    expect(r.queryByText('Two sources agreeing within 1 cent count as confirmed. Otherwise the freshest shop source wins.')).toBeNull();
  });
});

describe('PlanChooser', () => {
  test('the three plans with total, stores, saving and items priced; the left-out item; Use this plan regroups the list', async () => {
    const r = await mount(<PlanChooser />);
    for (const s of ['Plans', 'Compared with your usual shop, Albert Heijn', 'Best two shops', '€34.93', 'Cheapest per item', '€34.63', 'Best single shop', '€40.73', 'saves €7.02', 'saves €7.32', 'saves €1.22',
      'Three stops. Saves €0.30 more than two shops.', 'Lidl is not offered: it has no counted price for Appelsap 1 L.', 'Use this plan']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    expect(r.getAllByText('11 of 12 items priced').length).toBe(3);
    expect(r.getByText(/No price for Tahin 250 g It is left out of every plan equally\./)).toBeTruthy();
    expect(r.getByTestId('plan-two').props.accessibilityState).toMatchObject({ checked: true });
    await act(async () => { fireEvent.press(r.getByTestId('plan-item')); });
    expect(r.getByTestId('plan-item').props.accessibilityState).toMatchObject({ checked: true });
    expect(r.getByTestId('plan-two').props.accessibilityState).toMatchObject({ checked: false });
    await act(async () => { fireEvent.press(r.getByText('Use this plan')); });
    await settle();
    expect(useSession.getState().state).toBe('plan'); // the demo's own motion: the plan frame
  });
});

describe('three languages, dark', () => {
  const WORDS: Record<Lang, [string, string[]][]> = {
    en: [],
    nl: [['prices', ['Nu het goedkoopst: Albert Heijn met de aanbieding', '25 % korting', 'bevestigd', 'Andere gevonden producten', 'alternatief?', 'Kipfilet 500 g · telt niet mee: ander formaat', '€ 4,87', 'Sluiten']],
      ['plan', ['Plannen', 'Vergeleken met je vaste winkel, Albert Heijn', 'Beste twee winkels', 'Per product goedkoopst', 'bespaart € 7,02', '11 van 12 producten met prijs', 'Gebruik dit plan']]],
    ar: [['prices', ['الأرخص الآن: Albert Heijn مع العرض', 'خصم ٢٥ %', 'مؤكَّد', 'منتجات أخرى وُجدت', 'بديل؟']],
      ['plan', ['الخطط', 'أفضل متجرين', 'استخدم هذه الخطة']]],
  };
  for (const lang of ['nl', 'ar'] as const) {
    test(`${lang}: the frame words, amounts isolated`, async () => {
      useSession.setState({ lang, theme: 'dark' });
      for (const [which, words] of WORDS[lang]) {
        const r = await mount(which === 'prices' ? <ItemPrices /> : <PlanChooser />);
        for (const w of words) expect(r.getAllByText(lang === 'ar' ? arText(w) : w).length).toBeGreaterThan(0);
        await r.unmount();
      }
    });
  }
  // The line begins with the shop's own name for the product: left to right, the app's price stood beside the word for the price file.
  test('ar: a product, its prices and its offer are one right-to-left line', async () => {
    useSession.setState({ lang: 'ar' });
    const r = await mount(<ItemPrices />);
    const lines = r.getAllByText(/Kipfilet [56]00 g/, { normalizer: (x) => x }).map((n) => [n.props.children].flat().join('')).filter((s) => s.includes(' · '));
    expect(lines).toHaveLength(4);
    for (const line of lines) expect([rtlParts(line)?.[0], digitAfterDot(line)]).toEqual([expect.stringMatching(/^Kipfilet [56]00 g$/), false]);
  });
  test('ar: an amount is one isolated run', async () => {
    useSession.setState({ lang: 'ar' });
    const r = await mount(<PlanChooser />);
    expect(r.getAllByText(arText('٣٤٫٩٣ يورو')).length).toBeGreaterThan(0);
  });
});
