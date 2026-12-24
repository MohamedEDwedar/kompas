import { Text } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { act, renderRouter, screen } from 'expo-router/testing-library';
import { store } from '../../../node_modules/expo-router/build/global-state/router-store';
import { productHref } from '../productHref';

// A product key is a name off a receipt: whatever it holds, the page must get it back exactly, through the real router.
const KEYS = ['Melk', 'two words', 'half/om', '50% off', '1+1', 'a/b 50% + c', 'Sap 100%', 'Cola%41', 'a%2Fb', 'x%25y', 'wat? #1', 'Melk:boodschappen', 'حليب'];

function Page() {
  const { key } = useLocalSearchParams<{ key: string }>();
  return <Text testID="key">{key}</Text>;
}
const routes = { index: () => null, 'money/product/[key]': Page };
const shown = (key: string) => expect(screen.getByTestId('key')).toHaveTextContent(key, { exact: true });
// The router writes the address with the characters a path may hold left as they are.
const written = (key: string) => (productHref(key) as string).replace(/%(24|26|2B|2C|3A|3B|3D|40)/g, (c) => decodeURIComponent(c));

describe('productHref', () => {
  it.each(KEYS)('a push gives the page "%s", and writes it as the address', async (key) => {
    await renderRouter(routes, { initialUrl: '/' });
    await act(async () => { router.push(productHref(key)); });
    shown(key);
    // The address the web build writes, and reads again on a reload.
    expect(store.linking!.getPathFromState(store.state!, store.linking!.config)).toBe(written(key));
  });

  it.each(KEYS)('opening that address (a reload) gives the page "%s"', async (key) => {
    await renderRouter(routes, { initialUrl: written(key) });
    shown(key);
  });
});
