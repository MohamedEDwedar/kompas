import { Pressable, Text } from 'react-native';
import { router, Stack, useLocalSearchParams, type Href } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { OverlayRouteGuard } from '@/components/OverlayRouteGuard';
import { storeHref } from '@/hooks/useStores';
import { goBack, resetBackTrail } from '../goBack';
import { productHref } from '../productHref';

// Back returns to the address a screen was opened by. A product's or a shop's name is part of that address and may hold a
// slash or a percent sign; the router's own pathname gives it decoded, and "/money/product/half/om" is no page.
const Page = (id: string, fallback: string) => function Shown() {
  const { key } = useLocalSearchParams<{ key: string }>();
  return <><Text testID={id}>{key}</Text><Pressable testID={`${id}-back`} onPress={() => goBack(router, fallback as Href)}><Text>back</Text></Pressable></>;
};
const routes = {
  _layout: () => <><Stack /><OverlayRouteGuard /></>,
  index: () => null,
  'money/product/[key]': Page('product', '/money'),
  'shopping/shops/[key]': Page('shop', '/shopping/shops'),
};
const push = (href: Href) => act(async () => { router.push(href); });
const back = (id: string) => act(async () => { fireEvent.press(screen.getByTestId(`${id}-back`)); });
beforeEach(() => resetBackTrail());

const NAMES = ['Melk', 'half/om', '50% off', 'Cola%41', 'a%2Fb'];

it.each(NAMES)('from a shop back to the product "%s"', async (name) => {
  await renderRouter(routes, { initialUrl: '/' });
  await push(productHref(name));
  await push(storeHref('name:LIDL'));
  await back('shop');
  expect(screen.getByTestId('product')).toHaveTextContent(name, { exact: true });
});

it.each(NAMES)('from a product back to the shop "%s"', async (name) => {
  await renderRouter(routes, { initialUrl: '/' });
  await push(storeHref(`name:${name}`));
  expect(screen.getByTestId('shop')).toHaveTextContent(`name:${name}`, { exact: true });
  await push(productHref('Melk'));
  await back('product');
  expect(screen.getByTestId('shop')).toHaveTextContent(`name:${name}`, { exact: true });
});
