import type { IncomingShare } from '../types';

// The web build is not a share target.
export const incomingShare: IncomingShare = { useText: () => ({ text: null, clear: () => {} }) };
