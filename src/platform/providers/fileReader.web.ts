import type { FileReader } from '../types';

const unavailable = (): Promise<never> => Promise.reject(new Error('not available on web'));
export const fileReader: FileReader = { readText: unavailable, readBytes: unavailable };
