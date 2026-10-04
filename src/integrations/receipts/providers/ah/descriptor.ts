import type { SourceDescriptor } from '../../source';

export const descriptor: SourceDescriptor = { id: 'ah', name: 'Albert Heijn', shortName: 'AH', kind: 'store', auth: 'webview_oauth', chain: { pattern: /albert\s*heijn|^ah\b/i, label: 'Albert Heijn' }, subtitleWord: 'AH', merchantAliases: ['albert heijn', 'ah', 'ah to go', 'albert heijn to go'], repairReceipts: true };
