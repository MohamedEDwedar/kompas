import type { SourceDescriptor } from '../../source';

// Reads store receipts too, so its signed-out sub says so. Brand colours are third-party (drift-check marker kept).
export const descriptor: SourceDescriptor = {
  id: 'jumbo', name: 'Jumbo', shortName: 'Jumbo', kind: 'store', auth: 'webview_oauth',
  brand: { color: '#EEB717', fg: '#222222' }, // eslint-disable-line design
  loginUrl: 'about:blank', signedOutSub: 'receipts-from-the-shop-and-its-website', chain: { pattern: /\bjumbo\b/i, label: 'Jumbo' }, subtitleWord: 'Jumbo', merchantAliases: ['jumbo', 'jumbo supermarkten'],
};
