import { redirectSystemPath } from '../../../app/+native-intent';
import { pendingShareUri } from '@/lib/shareOpen';
import { inviteLink } from '@/sharing/inviteLink';
import { usePairing } from '@/state/pairing';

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
  it('sends the pages Savings and Fixed costs replaced to the right one (Clarity C6)', () => {
    expect(go('kompas://plan/goals')).toBe('/plan/savings');
    expect(go('kompas:///plan/health?state=nopayday')).toBe('/plan/savings?state=nopayday');
    expect(go('kompas://plan/provisions')).toBe('/plan/fixed?filter=yearly');
    expect(go('/plan/provisions?filter=ending&demo=1')).toBe('/plan/fixed?filter=yearly&demo=1');
  });
  it('leaves a new path unchanged', () => {
    expect(go('/agenda?state=empty')).toBe('/agenda?state=empty');
    expect(go('kompas://agenda')).toBe('kompas://agenda');
  });
  it('an invite link waits for the question on the join page, and is not in the address', () => {
    const payload = JSON.stringify({ householdId: 'a'.repeat(32), inviterPublicKey: btoa('k'.repeat(32)), nonce: btoa('n'.repeat(16)), expiresAt: '2026-10-05T12:10:00.000Z' });
    for (const link of [inviteLink(payload), inviteLink(payload).replace('kompas://', '/'), inviteLink(payload).replace('kompas://', 'kompas:///')]) {
      usePairing.setState({ invite: null });
      expect(go(link)).toBe('/settings/household/join');
      expect(usePairing.getState().invite).toBe(payload);
    }
  });
  it('a join address that is no invite opens Today and keeps nothing', () => {
    usePairing.setState({ invite: null });
    for (const link of ['kompas://join?p=abc', 'kompas://join', '/join?p=%3Cscript%3E', `kompas://join?p=${'A'.repeat(5000)}`]) expect(go(link)).toBe('/');
    expect(usePairing.getState().invite).toBeNull();
  });
  it('parks a content:// share and opens share-open', () => {
    expect(go('content://x/y.kompas')).toBe('/share-open');
    expect(pendingShareUri()).toBe('content://x/y.kompas');
  });
});
