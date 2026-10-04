import { PAYLATER_PROVIDER_LABEL, payLaterLabel } from '@/integrations/liabilities/paylater';
import { CREDIT_PROVIDERS } from '@/integrations/ai/classifyQuestions';
import { METHOD_OPTIONS, DEBT_METHODS } from '@/integrations/mail/extractQuestions';
import { liabilitySources } from '@/integrations/liabilities/registry';

test('today\'s five lists, as they are', () => {
  expect(PAYLATER_PROVIDER_LABEL).toEqual({ klarna: 'Klarna', riverty: 'Riverty', in3: 'in3', afterpay: 'AfterPay', billink: 'Billink' });
  expect([...CREDIT_PROVIDERS]).toEqual(['klarna', 'riverty', 'in3', 'afterpay', 'billink', 'credit_card', 'other_credit', 'none']);
  expect([...METHOD_OPTIONS]).toEqual(['ideal', 'card', 'paypal', 'klarna', 'riverty', 'in3', 'giftcard', 'pay_later_30', 'pay_in_3', 'financing', 'unknown']);
  expect([...DEBT_METHODS].sort()).toEqual(['financing', 'in3', 'klarna', 'pay_in_3', 'pay_later_30', 'riverty']);
  expect(liabilitySources.all.map((s) => s.id)).toEqual(['klarna', 'riverty', 'in3']);
  expect(payLaterLabel('Klarna Bank AB')).toBe('Klarna');
  expect(payLaterLabel('Billink BV')).toBe('Billink');
  expect(payLaterLabel('Coolblue', 'afterpay')).toBe('AfterPay');
});
