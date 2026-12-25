import { act, fireEvent, render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { arText, digitAfterDot, rtlParts } from '@/test-utils/arabic';
import { sheetIdFromPrototype, useOverlay } from '@/state/overlay';
import { useSession, type Lang } from '@/state/session';
import { withSafeArea } from '@/test-utils/safeArea';
import { Sheet } from '../../Sheet';
import { ItemPrices, ItemPricesAlternative, ItemPricesAnswered, ItemPricesDiffer, ItemPricesEstimated } from '../ItemPrices';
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
    for (const s of ['Kipfilet 600 g', 'Cheapest found: Albert Heijn with the offer', 'Albert Heijn', 'Lidl', 'Jumbo', '25 % off', 'confirmed', '€4.87', '€5.99', '€6.29',
      'Kipfilet 600 g · app €6.49 · file €6.49 · offer until 20 Sep', 'Kipfilet 600 g · price file 12 Sep', 'Kipfilet 600 g · from your receipts 3 Sep', 'Other products found', 'alternative?', 'Kipfilet 500 g · not counted: other size', '€5.29',
      'Two sources agreeing within 1 cent count as confirmed. Otherwise the freshest shop source wins.', 'Close']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    expect(['Shop app', 'Price file', 'Your receipts'].map((s) => r.getAllByLabelText(s).length)).toEqual([2, 2, 1]); // Lidl's other size comes from its app
    for (const s of ['Is this it?', 'This is it', 'Estimated', /not reachable/]) expect(r.queryByText(s)).toBeNull();
    expect(r.getByText('Kipfilet 600 g · app €6.49 · file €6.49 · offer until 20 Sep')).toBeTruthy();
  });

  test('Edit item opens the item sheet for this item', async () => {
    const r = await mount(<ItemPrices />);
    await act(async () => { fireEvent.press(r.getByText('Edit item')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'list-item', props: { itemId: 4 } });
  });

  test('no price is called the cheapest when a shop did not answer, or when the list changed since; the store whose app could not be reached says so', async () => {
    for (const [state, down] of [['prices-noanswer', 1], ['prices-changed', 0], ['checking', 0]] as const) {
      useSession.setState({ state });
      const r = await mount(<ItemPrices />);
      expect([state, r.queryByText(/Cheapest found/), r.queryAllByText(/app not reachable/).length]).toEqual([state, null, down]);
      await r.unmount();
    }
  });
});

describe('ItemPricesEstimated (Volkoren brood)', () => {
  test('a guess says so and why, stands at its amount and is never the cheapest; it has no source', async () => {
    const r = await mount(<ItemPricesEstimated />);
    for (const s of ['Volkoren brood', 'Cheapest found: Lidl', 'Estimated', 'based on the other shops', '€1.52', 'Volkoren brood · from your receipts 3 Sep', 'Volkoren brood · app today', 'An estimate is never the cheapest price.']) expect(r.getAllByText(s)).toHaveLength(1);
    expect(r.queryByText(/Two sources agreeing/)).toBeNull();
    expect(r.getAllByTestId(/^price-/).map((n) => n.props.testID)).toEqual(['price-lidl', 'price-jumbo', 'price-ah']); // the cheapest first
  });
});

describe('ItemPricesAlternative (Appelsap)', () => {
  const HINT = 'It does not count until you say so. Kompas remembers your answer for this product.';
  const answer = async (words: 'This is it' | 'Not this') => {
    const r = await mount(<ItemPricesAlternative />);
    await act(async () => { fireEvent.press(r.getByText(words)); });
    await settle();
    return r;
  };
  test('what is perhaps the product stands apart with two answers, and nothing is called the cheapest', async () => {
    const r = await mount(<ItemPricesAlternative />);
    for (const s of ['Appelsap 1 L', '€1.29', 'Appelsap 1 L · app today', 'no price', 'Is this it?', 'alternative?', 'Troebel appelsap 1 L', '€0.99', 'This is it', 'Not this', HINT]) expect(r.getAllByText(s)).toHaveLength(1);
    for (const s of [/Cheapest found/, 'Other products found', /not counted/]) expect(r.queryByText(s)).toBeNull();
  });
  test('"This is it": it is Lidl\'s price from then on; Undo asks again', async () => {
    const r = await answer('This is it');
    for (const s of ['Is this it?', 'no price', HINT]) expect(r.queryByText(s)).toBeNull();
    for (const s of ['Cheapest found: Lidl', 'Troebel appelsap 1 L · app today', 'Troebel appelsap 1 L · your answer: this is it', 'Change']) expect(r.getByText(s)).toBeTruthy();
    expect(useOverlay.getState().toast).toMatchObject({ text: 'Counted from now on', action: { label: 'Undo' } });
    await act(async () => { useOverlay.getState().toast!.action!.onPress(); });
    await settle();
    expect(r.getByText('Is this it?')).toBeTruthy();
    expect(useOverlay.getState().toast).toBeNull();
  });
  test('"Not this": it does not count, and stays with that answer', async () => {
    const r = await answer('Not this');
    for (const s of ['Is this it?', 'Troebel appelsap 1 L']) expect(r.queryByText(s)).toBeNull();
    for (const s of ['Cheapest found: Jumbo', 'Other products found', 'Troebel appelsap 1 L · your answer: not this', 'Change']) expect(r.getByText(s)).toBeTruthy();
    expect(useOverlay.getState().toast).toMatchObject({ text: 'Left out from now on', action: { label: 'Undo' } });
    await act(async () => { useOverlay.getState().toast!.action!.onPress(); });
    await settle();
  });
});

describe('ItemPricesAnswered (Appelsap)', () => {
  test('two answers, each with a way to change it, the cheapest first; what counts is the price of its shop', async () => {
    const r = await mount(<ItemPricesAnswered />);
    for (const s of ['Appelsap 1 L', 'Cheapest found: Lidl', 'Troebel appelsap 1 L · app today', '€1.29', '€1.59', 'Other products found', 'Appeldrank 1 L · your answer: not this', '€0.89', 'Troebel appelsap 1 L · your answer: this is it',
      'Two sources agreeing within 1 cent count as confirmed. Otherwise the freshest shop source wins.']) expect(r.getAllByText(s)).toHaveLength(1);
    for (const s of ['Is this it?', 'alternative?', 'no price', /not counted/]) expect(r.queryByText(s)).toBeNull();
    expect(r.getAllByTestId(/^price-/).map((n) => n.props.testID)).toEqual(['price-lidl', 'price-jumbo', 'price-ah', 'price-said-0', 'price-said-1']);
  });
  test('"Change" makes it a question again', async () => {
    const r = await mount(<ItemPricesAnswered />);
    await act(async () => { fireEvent.press(r.getAllByText('Change')[1]); });
    await settle();
    for (const s of ['Is this it?', 'This is it', 'Not this', 'Troebel appelsap 1 L', 'no price', 'Appeldrank 1 L · your answer: not this', 'Change']) expect(r.getAllByText(s)).toHaveLength(1);
    for (const s of [/Cheapest found/, 'Troebel appelsap 1 L · your answer: this is it']) expect(r.queryByText(s)).toBeNull();
    await act(async () => { fireEvent.press(r.getByText('This is it')); }); // as the frame has it, for the next test
    await settle();
  });
});

test('the frames open from the prototype\'s ids', () => {
  expect(['sh-item-prices-estimated', 'sh-item-prices-alternative', 'sh-item-prices-answered'].map(sheetIdFromPrototype)).toEqual(['item-prices-estimated', 'item-prices-alternative', 'item-prices-answered']);
});

describe('ItemPricesDiffer (Eieren)', () => {
  test('the sources disagree: each one with its price and date, the app counts', async () => {
    const r = await mount(<ItemPricesDiffer />);
    for (const s of ['Eieren 10 stuks', 'Sources disagree for Albert Heijn: the freshest shop source is used', 'prices differ', 'counted: app', 'Shop app', 'Price file', 'today', '12 Sep', 'Eieren 10 stuks', 'Eieren 10 stuks · price file 12 Sep · app not reachable', 'Eieren 10 stuks · from your receipts 3 Sep', '€2.89', '€2.85', '€2.49', '€2.79']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    expect(r.queryByText('Two sources agreeing within 1 cent count as confirmed. Otherwise the freshest shop source wins.')).toBeNull();
  });
});

describe('PlanChooser', () => {
  test('the three plans with total, stores, saving and items priced; the left-out item; Use this plan regroups the list', async () => {
    const r = await mount(<PlanChooser />);
    for (const s of ['Plans', 'Compared with your usual shop, Albert Heijn', 'Two shops', '€34.93', 'Cheapest per item', '€34.63', 'One shop', '€40.70', '1 estimated',
      'Lidl is not offered: it has no counted price for Appelsap 1 L.', 'Use this plan']) expect(r.getAllByText(s)).toHaveLength(1);
    expect(r.getAllByText('11 of 12 items priced').length).toBe(3);
    expect(r.getAllByText('cheaper than your usual shop')).toHaveLength(2); // the single shop saves 1,25
    expect(r.queryByText(/saves|Best|stops/)).toBeNull();
    expect(r.getByText(/No price for Tahin 250 g It is left out of every plan equally\. From the prices Kompas found\./)).toBeTruthy();
    expect(r.getByTestId('plan-two').props.accessibilityState).toMatchObject({ checked: true });
    await act(async () => { fireEvent.press(r.getByTestId('plan-item')); });
    expect(r.getByTestId('plan-item').props.accessibilityState).toMatchObject({ checked: true });
    expect(r.getByTestId('plan-two').props.accessibilityState).toMatchObject({ checked: false });
    await act(async () => { fireEvent.press(r.getByText('Use this plan')); });
    await settle();
    expect(useSession.getState().state).toBe('plan'); // the demo's own motion: the plan frame
  });
});

test('no plan is called cheaper when a shop did not answer, or when the list changed', async () => {
  for (const state of ['prices-noanswer', 'prices-changed']) {
    useSession.setState({ state });
    const r = await mount(<PlanChooser />);
    expect([state, r.queryByText('cheaper than your usual shop'), r.getAllByText('€34.93').length]).toEqual([state, null, 1]);
    await r.unmount();
  }
});

describe('three languages, dark', () => {
  const WORDS: Record<Lang, [string, string[]][]> = {
    en: [],
    nl: [['prices', ['Goedkoopst gevonden: Albert Heijn met de aanbieding', '25 % korting', 'bevestigd', 'Andere gevonden producten', 'alternatief?', 'Kipfilet 500 g · telt niet mee: ander formaat', '€ 4,87', 'Sluiten']],
      ['plan', ['Plannen', 'Vergeleken met je vaste winkel, Albert Heijn', 'Twee winkels', 'Eén winkel', 'Per product goedkoopst', 'goedkoper dan je vaste winkel', '1 geschat', '11 van 12 producten met prijs', 'Gebruik dit plan']]],
    ar: [['prices', ['الأرخص مما وُجد: Albert Heijn مع العرض', 'خصم ٢٥ %', 'مؤكَّد', 'منتجات أخرى وُجدت', 'بديل؟']],
      ['plan', ['الخطط', 'متجران', 'متجر واحد', 'استخدم هذه الخطة']]],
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
  // The line begins with the shop's own name for the product: left to right, the last price stood at the end, away from its own word.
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
