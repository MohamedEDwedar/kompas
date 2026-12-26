import { codesFor } from '@/integrations/llm/people';
import { storeDb } from '@/test-utils/storeFixture';
import { knownNames } from '../people';

// Who is on the list of the names that go out as a code (the privacy review of K-1: I-1, M-1). The people are made up.
async function sent(payee: string, text: string, key = 'iban:NL01TEST0000000001') {
  const { db, bank } = await storeDb();
  await bank(key, '2026-09-01', -4501, { descriptionRaw: `SEPA Overboeking   Naam: ${payee}`, displayName: payee, counterpartyName: payee });
  return codesFor(await knownNames(db)).hide(text);
}

describe('a payment to two people, or with a title in front: each on the list, and by the name alone (I-1)', () => {
  test.each<[payee: string, text: string, sent: string]>([
    ['L. Anker e/o K. Mus', 'Huur L. Anker', 'Huur [p-1]'],
    ['L. Anker e/o K. Mus', 'Huur K. Mus', 'Huur [p-1]'],
    ['L. Anker e/o K. Mus', 'Huur L. Anker e/o K. Mus', 'Huur [p-1]'],
    ['Lisa Anker en/of Kees Mus', 'lening van Lisa Anker', 'lening van [p-1]'],
    ['Lisa Anker en/of Kees Mus', 'Lening van Kees', 'Lening van [p-1]'],
    ['LISA EN/OF KEES MUS', 'Cadeau Lisa', 'Cadeau [p-1]'],
    ['L. Anker en K. Mus', 'Huur K. Mus', 'Huur [p-1]'],
    ['Hr L Anker,Mw K Mus', 'Huur K. Mus', 'Huur [p-1]'],
    ['Hr J de Wit', 'Huur J. de Wit', 'Huur [p-1]'],
    ['De heer en mevrouw J. de Wit', 'Huur J. de Wit', 'Huur [p-1]'],
    ['Mevr. Lisa Anker', 'Les van Lisa', 'Les van [p-1]'],
    ['Fam. L. Anker', 'Huur L. Anker', 'Huur [p-1]'],
    ['Lisa Anker via Tikkie', 'Tikkie van Lisa Anker', 'Tikkie van [p-1]'],
    ['J. Jansen - Bakkerij De Hoek B.V.', 'Bakkerij De Hoek B.V. en J. Jansen', 'Bakkerij De Hoek B.V. en [p-1]'],
    ['Bakkerij De Hoek B.V. inz. L. Jansen', 'Bakkerij De Hoek B.V. en L. Jansen', 'Bakkerij De Hoek B.V. en [p-1]'],
    // A surname on its own goes, also behind a title (K-17), and what a payment is for is nobody.
    ['Hr. Zwartkruis', 'Feest Zwartkruis', 'Feest Zwartkruis'],
    ['Anker, L.', 'Feest bij L.', 'Feest bij L.'], // one letter is nobody
    ['L. Anker inz. Fietstocht', 'Kosten Fietstocht', 'Kosten Fietstocht'],
  ])('%s: "%s"', async (payee, text, out) => expect(await sent(payee, text)).toBe(out));
});

test('a payment that has no key yet is a person\'s, unless its name is surely a company\'s (M-1)', async () => {
  expect(await sent('Roos Bloem', 'Cadeau Roos Bloem', '')).toBe('Cadeau [p-1]');
  expect(await sent('Ziggo Services B.V.', 'Contract Ziggo Services B.V.', '')).toBe('Contract Ziggo Services B.V.');
});
