import type { ChoiceQuestion, OptionSpec } from '@/integrations/classifier';

// The meaning check of a translated incoming text (integrations/translate/meaning.ts): the classifier says what the
// original is about and what the translation is about; the same topic, both confidently, means the meaning survived.
// Bump the version when a wording changes.
export const TRANSLATE_CHECK_VERSION = 'translateCheck.jev@v1';

export const TOPICS: Record<string, OptionSpec> = {
  housing: { what: 'Rent, mortgage, service costs, repairs, furniture and household goods.' },
  food: { what: 'Groceries, restaurants, snacks and drinks.' },
  transport: { what: 'Fuel, car costs, public transport, parking and taxis.' },
  health: { what: 'Doctor, dentist, pharmacy, therapy and health insurance.' },
  personal: { what: 'Clothes, shoes, hairdresser and cosmetics.' },
  leisure: { what: 'Cinema, events, games, hobbies and sports.' },
  bills: { what: 'Energy, water, internet, phone and insurance.' },
  work: { what: 'Salary, invoices for work and business costs.' },
  family: { what: 'Childcare, school, presents and gifts.' },
  travel: { what: 'Trips, hotels and flights.' },
  government: { what: 'Taxes, fines, municipal charges and benefits.' },
  appointment: { what: 'A meeting or visit: a booking, a delivery, a check-up.' },
  other: 'Fits none of these, or the text is too short to tell what it is about.',
};

export const topicQuestion = (path: string): ChoiceQuestion<string> => ({ kind: 'choice', prompt: `What is the text at \`${path}\` about?`, options: TOPICS });
