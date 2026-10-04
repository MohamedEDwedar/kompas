import type { FileSharer } from '../types';

// The web build has no share sheet for files: isAvailable is false, share says so.
export const fileSharer: FileSharer = {
  isAvailable: async () => false,
  share: () => Promise.reject(new Error('not available on web')),
};
