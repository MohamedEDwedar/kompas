jest.mock('expo-crypto', () => ({ getRandomValues: jest.fn((a: Uint8Array) => a.fill(7)) }));
import { getRandomValues } from 'expo-crypto';
import { installCrypto } from '../cryptoPolyfill';

test('a runtime without Web Crypto gets the native generator', () => {
  const g: { crypto?: { getRandomValues?: unknown } } = {};
  installCrypto(g);
  expect(g.crypto?.getRandomValues).toBe(getRandomValues);
});

test('a crypto object without getRandomValues keeps its other members', () => {
  const subtle = {};
  const g: { crypto?: { getRandomValues?: unknown; subtle?: object } } = { crypto: { subtle } };
  installCrypto(g);
  expect(g.crypto?.getRandomValues).toBe(getRandomValues);
  expect(g.crypto?.subtle).toBe(subtle);
});

test('an existing generator is left alone', () => {
  const own = () => undefined;
  const g = { crypto: { getRandomValues: own } };
  installCrypto(g);
  expect(g.crypto.getRandomValues).toBe(own);
});
