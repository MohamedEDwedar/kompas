import { redirectSystemPath } from '../../../app/+native-intent';
import { clearPendingShareUri, pendingShareUri } from '../shareOpen';

// S21: a file reaches /share-open only through the system's own intent, never through a link's query string.
beforeEach(clearPendingShareUri);

test('a system file URL is parked and the route carries no uri', () => {
  expect(redirectSystemPath({ path: 'content://media/x.kompas', initial: true })).toBe('/share-open');
  expect(pendingShareUri()).toBe('content://media/x.kompas');
  clearPendingShareUri();
  expect(pendingShareUri()).toBeNull();
});

test('a deep link naming a uri parks nothing and other paths pass through', () => {
  expect(redirectSystemPath({ path: 'kompas://share-open?uri=file%3A%2F%2F%2Fdata%2Fx', initial: false })).toBe('kompas://share-open?uri=file%3A%2F%2F%2Fdata%2Fx');
  expect(pendingShareUri()).toBeNull();
  expect(redirectSystemPath({ path: '/settings', initial: false })).toBe('/settings');
});

test('the manifest filters are not BROWSABLE for files', () => {
  const filters = require('../../../app.json').expo.android.intentFilters as Array<{ category: string[]; data: Array<{ scheme: string }> }>;
  for (const f of filters.filter((x) => x.data.some((d) => d.scheme === 'file' || d.scheme === 'content'))) expect(f.category).not.toContain('BROWSABLE');
});
