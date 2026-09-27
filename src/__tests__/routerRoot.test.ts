import fs from 'node:fs';
import path from 'node:path';

// Expo Router prefers `src/app` over the repo's `app/` as its routes root. A `src/app` folder (the Phase 1
// plan's first name for `src/services`) made the web export ship with no routes at all.
test('there is no src/app folder to shadow the app/ routes', () => {
  expect(fs.existsSync(path.join(__dirname, '..', 'app'))).toBe(false);
});
