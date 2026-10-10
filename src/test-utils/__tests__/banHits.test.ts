import { banHits, createBanHits } from '../banHits';

const ban = {
  en: [{ id: 'contract', re: '\\bcontracts?\\b', hint: 'Fixed cost' }, { id: 'store', re: '\\bstores?\\b', hint: 'Shop' }],
  nl: [{ id: 'abonnement', re: 'abonnement', hint: 'Vaste last' }],
  ar: [{ id: 'household-old', re: 'منزلي', hint: 'الأسرة' }],
};
const allow = [
  { re: 'contract', frames: ['plan-fixed-detail'] },
  { re: '^Abonnement$', frames: '*' as const },
  { re: '^منزلي$' },
];
const hits = createBanHits(ban, allow);
const ids = (text: string, lang: 'en' | 'nl' | 'ar') => hits(text, lang).map((h) => h.id);

describe('createBanHits', () => {
  test('a clean text passes, a banned word hits', () => {
    expect(ids('Fixed cost', 'en')).toEqual([]);
    expect(ids('Store detail', 'en')).toEqual(['store']);
  });
  test('an allow entry with a frames list is never applied to an app string', () => {
    expect(ids('Contract', 'en')).toEqual(['contract']);
  });
  test('F22: an allow match excuses only the span the rule matched', () => {
    expect(ids('Abonnement', 'nl')).toEqual([]);
    expect(ids('Telefoonabonnement', 'nl')).toEqual(['abonnement']);
    expect(ids('Abonnement en abonnement', 'nl')).toEqual(['abonnement']);
    expect(ids('منزلي', 'ar')).toEqual([]);
    expect(ids('الدفع منزلي', 'ar')).toEqual(['household-old']);
    expect(hits('Contract and store', 'en').map((h) => h.id)).toEqual(['contract', 'store']);
  });
  test('a rule that matches twice is reported once', () => {
    expect(ids('Store, store', 'en')).toEqual(['store']);
  });
});

describe('the shipped lists', () => {
  test('a frames-only entry does not excuse an app string; a frameless one does', () => {
    expect(banHits('Contract', 'en').map((h) => h.id)).toEqual(['contract']);
    expect(banHits('Subscriptions', 'en')).toEqual([]);
    expect(banHits('Subscriptions and store', 'en').map((h) => h.id)).toContain('store');
    expect(banHits('Telefoonabonnement', 'nl').length).toBe(1);
    expect(banHits('وعاء ادخار', 'ar').length).toBe(1);
  });
  test('the Agenda alert phrases pass in the app; Alerts as a name stays banned', () => {
    expect(banHits('Alert 09:30', 'en')).toEqual([]);
    expect(banHits('No alert', 'en')).toEqual([]);
    expect(banHits('Alert the day before', 'en')).toEqual([]);
    expect(banHits('Alerts', 'en').map((h) => h.id)).toEqual(['inbox-words']);
  });
});
