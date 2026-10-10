import { redirectSystemPath } from '../../../app/+native-intent';
import { pendingShareUri } from '@/lib/shareOpen';

const go = (path: string) => redirectSystemPath({ path, initial: true });

describe('redirectSystemPath', () => {
  it('rewrites an old path to its new address', () => expect(go('/todo')).toBe('/agenda?filter=todos'));
  it('keeps the query of an old path', () => {
    expect(go('/stores/albert%20heijn?state=shared&demo=1')).toBe('/shopping/shops/albert%20heijn?state=shared&demo=1');
  });
  it('rewrites a full kompas:// link, host form and triple-slash form', () => {
    expect(go('kompas://todo?state=empty')).toBe('/agenda?filter=todos&state=empty');
    expect(go('kompas:///todo')).toBe('/agenda?filter=todos');
  });
  it('leaves a new path unchanged', () => {
    expect(go('/agenda?state=empty')).toBe('/agenda?state=empty');
    expect(go('kompas://agenda')).toBe('kompas://agenda');
  });
  it('parks a content:// share and opens share-open', () => {
    expect(go('content://x/y.kompas')).toBe('/share-open');
    expect(pendingShareUri()).toBe('content://x/y.kompas');
  });
});
