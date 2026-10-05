import type { FileWriter } from '../types';

export const fileWriter: FileWriter = {
  writeCache: () => { throw new Error('not available on web'); },
  copyToCache: async () => { throw new Error('not available on web'); },
};
