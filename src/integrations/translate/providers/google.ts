import { TranslateError, type Engine } from '../types';

// Stub: the tests come first.
export const google: Engine = {
  id: 'google',
  maxPerRequest: 0,
  maxCharsPerRequest: 0,
  async translate() { throw new TranslateError('network'); },
};
