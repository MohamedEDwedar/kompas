import { aiCallsPerTask, lastSyncDuration } from '../compose';

// Deferred items 2 and 4: Diagnose's per-task AI calls and the last sync's duration, in all three languages.
test('AI calls per task, in settings order, mail tasks together, empty tasks left out', () => {
  const n = { categorise: 8, chat: 3, explain: 1, mailClassify: 2, mailExtract: 1, receiptVision: 0 };
  expect(aiCallsPerTask(n, 'nl')).toBe('Per soort: Categoriseren 8 · Uitleg 1 · Assistent 3 · E-mail 3');
  expect(aiCallsPerTask({ categorise: 8, chat: 3, explain: 1 }, 'en')).toBe('Per kind: Categorise 8 · Explanations 1 · Assistant 3');
  expect(aiCallsPerTask({ categorise: 8, chat: 3, explain: 1 }, 'ar')).toBe('حسب النوع: التصنيف ٨ · الشرح ١ · المساعد ٣');
  expect(aiCallsPerTask({}, 'nl')).toBeNull();
});

test('the mail check (Jev) has its own label; task extraction counts with the other mail calls', () => {
  const n = { mailClassify: 1, mailExtract: 1, mailTask: 2, mailTriage: 7 };
  expect(aiCallsPerTask(n, 'nl')).toBe('Per soort: E-mail 4 · E-mailcontrole 7');
  expect(aiCallsPerTask(n, 'en')).toBe('Per kind: E-mail 4 · Mail check 7');
  expect(aiCallsPerTask({ mailTriage: 7 }, 'ar')).toBe('حسب النوع: فحص البريد ٧');
});

// Winkels (stores spec §2.5): Jev's four store checks and the owner's model's store insight count as one "Shops".
test('the store checks and the store insight count together under Shops', () => {
  const n = { storeMatch: 2, payeeType: 1, storeName: 1, storeLabel: 3, storeInsight: 4, chat: 1 };
  expect(aiCallsPerTask(n, 'nl')).toBe('Per soort: Assistent 1 · Winkels 11');
  expect(aiCallsPerTask(n, 'en')).toBe('Per kind: Assistant 1 · Shops 11');
  expect(aiCallsPerTask({ storeMatch: 2 }, 'ar')).toBe('حسب النوع: المتاجر ٢');
});

// Jev everywhere: the classifier's own areas get labels of their own instead of "Other"; the order checks (payment
// method, refunds, invoices and payments ↔ orders) count together.
test('the Jev areas have their own labels in all three languages', () => {
  const n = { recurringKind: 2, paymentMethod: 1, refundMatch: 1, invoiceMatch: 1, orderMatch: 2, wishMatch: 3, senderDiscovery: 4 };
  expect(aiCallsPerTask(n, 'en')).toBe('Per kind: Recognise fixed costs 2 · Check receipts 5 · Match wishes 3 · Find senders 4');
  expect(aiCallsPerTask(n, 'nl')).toBe('Per soort: Vaste lasten herkennen 2 · Bonnen controleren 5 · Wensen koppelen 3 · Afzenders vinden 4');
  expect(aiCallsPerTask(n, 'ar')).toBe('حسب النوع: التعرف على التكاليف الثابتة ٢ · فحص الإيصالات ٥ · مطابقة الأمنيات ٣ · العثور على المرسلين ٤');
  expect(aiCallsPerTask({ orderMatch: 1 }, 'en')).toBe('Per kind: Check receipts 1');
  expect(aiCallsPerTask(n, 'en')).not.toContain('Other');
});

test('a translation and the check of its meaning count together', () => {
  expect(aiCallsPerTask({ translate: 2, translateCheck: 3 }, 'en')).toBe('Per kind: Translation 5');
  expect(aiCallsPerTask({ translate: 1 }, 'nl')).toBe('Per soort: Vertaling 1');
});

test('every classifier task counts under a label', () => {
  const { CLASSIFIER_TASKS } = require('@/integrations/ai/route') as typeof import('@/integrations/ai/route');
  for (const task of CLASSIFIER_TASKS) expect(aiCallsPerTask({ [task]: 1 }, 'en')).not.toBeNull();
});

test('the shopping list counts its two classifier tasks together', () => {
  expect(aiCallsPerTask({ listWord: 2, productEquivalence: 1 }, 'en')).toContain('Shopping list 3');
});

test('the last sync\'s duration in seconds, one decimal', () => {
  expect(lastSyncDuration(2800, 'nl')).toBe('Laatste sync: 2,8 s');
  expect(lastSyncDuration(2849, 'en')).toBe('Last sync: 2.8 s');
  expect(lastSyncDuration(12000, 'ar')).toBe('آخر مزامنة: ١٢٫٠ ث');
});
