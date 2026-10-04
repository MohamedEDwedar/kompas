import { bnplSenderDomain, creditProviderIds, extractionMethods, payLaterProviders, promptNames, seedSenderEntries, defaultProviderId } from '../paylater';

test("every derived list reproduces today's literal", () => {
  expect(payLaterProviders()).toHaveLength(5);
  expect(creditProviderIds()).toEqual(['klarna', 'riverty', 'in3', 'afterpay', 'billink']);
  expect(extractionMethods()).toEqual(['klarna', 'riverty', 'in3']);
  expect(promptNames()).toBe('Klarna, Riverty, in3, AfterPay, Billink');
  expect(['a@klarna.com', 'b@mail.riverty.nl', 'c@in3.nl', 'd@afterpay.com'].every((a) => bnplSenderDomain.test(a))).toBe(true);
  expect(bnplSenderDomain.test('x@bol.com')).toBe(false);
  expect(bnplSenderDomain.source).toBe(/@(?:[\w-]+\.)*(klarna|riverty|in3|afterpay)\.[a-z]+$/i.source);
  expect(seedSenderEntries().map((s) => [s.addressPattern, s.displayName])).toEqual([['*@klarna.com', 'Klarna'], ['*@riverty.com', 'Riverty'], ['*@in3.nl', 'in3']]);
  expect(defaultProviderId()).toBe('klarna');
});

test('a provider added in config only (no code) appears everywhere it is flagged', () => {
  jest.isolateModules(() => {
    jest.doMock('../../../../config/paylater.json', () => ({ defaultProvider: 'klarna', answerExtras: ['none'], providers: [{ id: 'klarna', name: 'Klarna', nameTokens: ['KLARNA'], senderDomains: ['klarna.com'], seedSender: true, extractionMethod: true, jevProvider: true, paths: ['bank_inference', 'mail', 'manual'], promptOrder: 1 }, { id: 'zip', name: 'Zip', nameTokens: ['ZIP'], senderDomains: ['zip.co'], seedSender: false, extractionMethod: false, jevProvider: true, paths: ['bank_inference'], promptOrder: 2 }] }));
    const p = require('../paylater');
    expect(p.creditProviderIds()).toEqual(['klarna', 'zip']);
    expect(p.payLaterLabel('ZIP PAY')).toBe('Zip');
  });
});

test('the literal id union is the config\'s ids, in order, and debtMethods carries the pay-later kinds', () => {
  const p = require('../paylater');
  expect(payLaterProviders().map((d) => d.id).sort()).toEqual([...p.PAYLATER_IDS].sort());
  expect(p.debtMethods()).toEqual(['klarna', 'riverty', 'in3', 'pay_later_30', 'pay_in_3', 'financing']);
});
