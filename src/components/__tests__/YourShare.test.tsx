import { render } from '@testing-library/react-native';
import { useSession } from '@/state/session';
import { buildFixed } from '@/hooks/useFixed';
import { balanceValue } from '@/screens/settings/Sharing';
import type { BalanceView } from '@/sharing/settle';
import { MemberAvatarDot } from '../MemberAvatarDot';
import { YourShareMarker } from '../SharedMarker';
import { YourShare } from '../YourShare';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ get: async () => null, set: async () => undefined, delete: async () => undefined }) }));
beforeEach(() => useSession.setState({ lang: 'en', demo: false, theme: 'light' }));

test('UI9: the avatar dot is hidden from a screen reader (no stray initial)', async () => {
  const r = await render(<MemberAvatarDot name="Sara" hue="vers" />);
  expect(r.toJSON()).toMatchObject({ props: { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } });
});

test('UI9: the fixed-cost marker reads as one sentence: who it is shared with and your share', async () => {
  const r = await render(<YourShareMarker name="Sara" hue="vers" cents={2748} />);
  expect(r.getByLabelText('shared with ⁨Sara⁩, your share €27.48')).toBeTruthy();
});

test('UI7: from three members up the marker is neutral and counts, it does not name one member', async () => {
  const r = await render(<YourShareMarker name="Sara" hue="vers" cents={2748} others={2} />);
  expect(r.getByLabelText('shared with 2 members, your share €27.48')).toBeTruthy();
  expect(r.queryByText('S', { includeHiddenElements: true })).toBeNull();
  expect(r.getByText('2', { includeHiddenElements: true })).toBeTruthy();
});

test('UI7: a fixed row carries how many others it is shared with', () => {
  const c = (others: { name: string; color: string }[]) => ({
    id: 1, label: 'Rent', amountCents: 120000, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryKey: 'wonen', categoryLabel: 'Wonen', showInFixed: true,
    share: { yourShareCents: 40000, others },
  });
  const model = (others: { name: string; color: string }[]) => buildFixed({ now: new Date('2026-10-04T10:00:00Z'), lang: 'en', demo: false, payday: 25, commitments: [c(others)] as never, due: { dueCents: 0, paidCents: 0 } as never });
  expect(model([{ name: 'Sara', color: 'vers' }]).groups[0].rows[0].share).toMatchObject({ name: 'Sara', others: 1 });
  expect(model([{ name: 'Sara', color: 'vers' }, { name: 'Cas', color: 'brand' }]).groups[0].rows[0].share).toMatchObject({ others: 2 });
});

test('UI8: a shared cost whose other members have all left says so, with no empty "Shared with"', async () => {
  const r = await render(<YourShare cents={60000} ratio="100" others={[]} />);
  expect(r.getByText('No one else is in the household')).toBeTruthy();
  expect(r.queryByText('Shared with')).toBeNull();
  expect(r.queryByText('100')).toBeNull();
});

describe('hub value (UI4, UI3)', () => {
  const view = (rows: { memberId: string; name: string; cents: number }[], netted = false) => ({ rows, netted } as unknown as BalanceView);
  test('one open balance reads as one sentence with the amount inside it', () => {
    expect(balanceValue(view([{ memberId: 'a', name: 'Sara', cents: 8640 }]), 'en')).toBe('⁨Sara⁩ owes you €86.40');
    expect(balanceValue(view([{ memberId: 'a', name: 'Sara', cents: -8640 }]), 'nl')).toBe('Je bent ⁨Sara⁩ € 86,40 schuldig');
    expect(balanceValue(view([{ memberId: 'a', name: 'Sara', cents: 8640 }]), 'ar')).toMatch(/^يدين لك ⁨Sara⁩ بمبلغ ⁦/);
  });
  test('square, netted, or more than one open balance: no single name is shown', () => {
    expect(balanceValue(view([{ memberId: 'a', name: 'Sara', cents: 0 }]), 'en')).toBeUndefined();
    expect(balanceValue(view([{ memberId: 'a', name: 'Sara', cents: 2000 }, { memberId: 'b', name: 'Cas', cents: 5000 }]), 'en')).toBeUndefined();
    expect(balanceValue(view([{ memberId: 'a', name: 'Sara', cents: 2000 }], true), 'en')).toBeUndefined();
    expect(balanceValue(null, 'en')).toBeUndefined();
  });
});
