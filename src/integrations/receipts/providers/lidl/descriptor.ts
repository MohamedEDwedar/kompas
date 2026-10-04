import type { SourceDescriptor } from '../../source';

export const descriptor: SourceDescriptor = { id: 'lidl', name: 'Lidl Plus', shortName: 'Lidl', kind: 'store', auth: 'webview_oauth', chain: { pattern: /\blidl\b/i, label: 'Lidl' }, subtitleWord: 'Lidl Plus', merchantAliases: ['lidl', 'lidl plus'], repairReceipts: true };
