import { render } from '@testing-library/react-native';
import { LegacyRedirect } from '../LegacyRedirect';

let mockPath = '/';
let mockParams: Record<string, string | string[]> = {};
const mockRedirect = jest.fn((_: { href: string }) => null);
jest.mock('expo-router', () => ({
  usePathname: () => mockPath,
  useGlobalSearchParams: () => mockParams,
  Redirect: (p: { href: string }) => mockRedirect(p),
}));

beforeEach(() => mockRedirect.mockClear());

test('a path param is not leaked into the query and the incoming query is kept', async () => {
  mockPath = '/stores/albert%20heijn';
  mockParams = { key: 'albert heijn', state: 'shared' };
  await render(<LegacyRedirect />);
  expect(mockRedirect).toHaveBeenCalledWith({ href: '/shopping/shops/albert%20heijn?state=shared' });
});

test("the target's own query comes first", async () => {
  mockPath = '/todo';
  mockParams = { state: 'empty' };
  await render(<LegacyRedirect />);
  expect(mockRedirect).toHaveBeenCalledWith({ href: '/agenda?filter=todos&state=empty' });
});

test('a path that is not an old route renders nothing', async () => {
  mockPath = '/money';
  mockParams = {};
  const r = await render(<LegacyRedirect />);
  expect(mockRedirect).not.toHaveBeenCalled();
  expect(r.toJSON()).toBeNull();
});
