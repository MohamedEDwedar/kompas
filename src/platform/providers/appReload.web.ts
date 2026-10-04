import type { AppReload } from '../types';

export const appReload: AppReload = { reload: () => Promise.reject(new Error('not available on web')) };
