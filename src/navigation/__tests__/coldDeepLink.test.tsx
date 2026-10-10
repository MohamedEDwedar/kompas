import { Tabs } from 'expo-router';
import { Text } from 'react-native';
import { act } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import * as MoneyLayout from '../../../app/(tabs)/money/_layout';
import * as PlanLayout from '../../../app/(tabs)/plan/_layout';
import * as AgendaLayout from '../../../app/(tabs)/agenda/_layout';
import * as ShoppingLayout from '../../../app/(tabs)/shopping/_layout';
import * as SettingsLayout from '../../../app/(tabs)/settings/_layout';
import * as InboxLayout from '../../../app/(tabs)/inbox/_layout';
import { router } from 'expo-router';
import { store } from 'expo-router/build/global-state/router-store';

// A cold deep link must build [area root, target], so back lands on the area's overview, not on the previous tab.
const page = (name: string) => () => <Text>{name}</Text>;
// The real tab layout minus the bar and the + button; same backBehavior and popToTopOnBlur.
const TabsStub = () => (
  <Tabs backBehavior="history" screenOptions={{ headerShown: false, popToTopOnBlur: true }}>
    <Tabs.Screen name="index" />
    <Tabs.Screen name="money" />
    <Tabs.Screen name="plan" />
    <Tabs.Screen name="agenda" />
    <Tabs.Screen name="shopping" />
    <Tabs.Screen name="settings" options={{ href: null }} />
    <Tabs.Screen name="inbox" options={{ href: null }} />
  </Tabs>
);
const app = {
  '(tabs)/_layout': TabsStub,
  '(tabs)/index': page('today'),
  '(tabs)/money/_layout': MoneyLayout,
  '(tabs)/money/index': page('money'),
  '(tabs)/money/leaks': page('leaks'),
  '(tabs)/plan/_layout': PlanLayout,
  '(tabs)/plan/index': page('plan'),
  '(tabs)/plan/budgets': page('budgets'),
  '(tabs)/agenda/_layout': AgendaLayout,
  '(tabs)/agenda/index': page('agenda'),
  '(tabs)/shopping/_layout': ShoppingLayout,
  '(tabs)/shopping/index': page('shopping'),
  '(tabs)/shopping/lists/[id]': page('list'),
  '(tabs)/settings/_layout': SettingsLayout,
  '(tabs)/settings/index': page('settings'),
  '(tabs)/settings/sources/index': page('sources'),
  '(tabs)/settings/sources/banks': page('banks'),
  '(tabs)/inbox/_layout': InboxLayout,
  '(tabs)/inbox/index': page('inbox'),
};
const back = () => act(async () => { router.back(); });

test.each([
  ['/money/leaks', ['/money']],
  ['/plan/budgets', ['/plan']],
  ['/shopping/lists/1', ['/shopping']],
  ['/settings/sources/banks', ['/settings']] // sources is not a nested stack: back lands on the Settings overview,
])('cold %s: back walks up the area', async (url, ups) => {
  await renderRouter(app, { initialUrl: url });
  for (const up of ups) {
    await back();
    expect(store.getRouteInfo().pathname).toBe(up);
  }
});

test('cold /agenda root stays put', async () => {
  await renderRouter(app, { initialUrl: '/agenda' });
  expect(store.getRouteInfo().pathname).toBe('/agenda');
});
