import { act, render } from '@testing-library/react-native';
import { JumboHost } from '../Host';

// S3: the hidden jumbo.com WebView mounts only for a signed-in owner (the marker), a login or a bridge call.
// bridgeDemand is module state that stays set once wanted, so the no-marker test must run first in this file.
let mockProps: { source?: { uri: string } } = {};
let mockMarker: string | null = null;
jest.mock('react-native-webview', () => {
  const React = require('react');
  return { WebView: React.forwardRef((p: typeof mockProps, ref: React.Ref<unknown>) => { mockProps = p; React.useImperativeHandle(ref, () => ({ injectJavaScript: () => {} })); return null; }) };
});
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ get: async () => mockMarker, set: async () => {}, delete: async () => {} }) }));
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

test('no Jumbo marker: the host mounts nothing and loads no page', async () => {
  const r = await render(<JumboHost />);
  await settle();
  expect(mockProps.source).toBeUndefined();
  await r.unmount();
});

test('a Jumbo marker mounts the host at launch', async () => {
  mockMarker = '2026-10-01T00:00:00Z';
  const r = await render(<JumboHost />);
  await settle();
  expect(mockProps.source).toEqual({ uri: 'https://www.jumbo.com/' });
  await r.unmount();
});
