import cfg from '../../../config/typesafe.json';
import type { Question } from '@/integrations/typesafe/client';

// H1 (Jev everywhere, spec §2): the TypeSafe Jev questions about a recurring payment or income the detector found,
// and every threshold their answers are judged by, in one file so the wording can be reviewed and tuned in one place.
// Instructions and criteria are English (Jev's best language); the state stays as the bank wrote it. Question ids
// are ours (`r0`, `r0_contract`) and never reach the model; each question points at its candidate by path.
//
// State per candidate (`state.r<n>`): { name, direction, category, cadence, amount, dates, descriptions } — the
// payee name (withheld when it may be a private person's), the category key, the cadence, the median amount in
// euros, the latest dates and two PII-stripped descriptions. Never an IBAN or a person's name.

/** Confidence bands (config/typesafe.json): act ≥ 0.80; ask the owner 0.50–0.80 (the confirm queue); below, ignored. */
export const BAND_ACT: number = cfg.bands.act;
export const BAND_CHECK: number = cfg.bands.check;

/** The candidate's "sure" flag needs the formula ≥ 0.8 and the kind answer at least this sure (spec §2 H1). */
export const KIND_SURE: number = BAND_ACT;

/** Logged in llm_calls.prompt_version and kept with each cached answer; bump when wording or options change. */
export const RECURRING_JEV_VERSION = 'recurring.jev@v1';

/** The latest dates sent per candidate: enough to see the rhythm, not a statement. */
export const DATES_SHOWN = 6;

type Criterion = string | { what: string; not_for?: string; examples?: string[] };

export const SPEND_KINDS = ['subscription', 'utility_telecom', 'insurance', 'housing', 'loan_or_pay_later', 'tax_or_levy', 'membership', 'savings_transfer', 'transfer_to_person', 'regular_shopping', 'other'] as const;
export const INCOME_KINDS = ['salary', 'holiday_pay', 'thirteenth_month', 'benefit_or_allowance', 'savings_transfer', 'transfer_to_person', 'other'] as const;
export type RecurringKind = (typeof SPEND_KINDS)[number] | (typeof INCOME_KINDS)[number];

/**
 * Payments of these kinds are not fixed costs: at ≥ BAND_ACT they are not proposed (spec §2 H1, Review Focus 1 —
 * a monthly Tikkie to a housemate). Below, they are proposed as today and the owner decides.
 */
export const NOT_A_FIXED_COST: ReadonlySet<RecurringKind> = new Set<RecurringKind>(['transfer_to_person', 'savings_transfer', 'regular_shopping']);

const CRITERIA: Record<RecurringKind, Criterion> = {
  subscription: { what: 'A streaming, software, news, box or other service subscription.', not_for: 'a gym or club (membership); phone or internet (utility_telecom)', examples: ['Netflix', 'Spotify', 'NRC', 'HelloFresh'] },
  utility_telecom: { what: 'Energy, water, mobile phone, home internet or television.', examples: ['Vattenfall', 'Eneco', 'Vitens', 'Ziggo', 'KPN', 'Odido'] },
  insurance: { what: 'An insurance premium: health, car, home contents, liability, travel or other.', examples: ['Zilveren Kruis', 'Centraal Beheer', 'FBTO'] },
  housing: { what: 'Rent, mortgage or service costs for the home.', examples: ['Woonstichting', 'huur', 'hypotheek'] },
  loan_or_pay_later: { what: 'A loan repayment, a buy-now-pay-later or instalment plan, or a credit-card bill.', examples: ['DUO', 'Klarna', 'in3', 'Termijn 3 van 6'] },
  tax_or_levy: { what: 'National tax, municipal or water board levies.', examples: ['Belastingdienst', 'Gemeente', 'Waterschap'] },
  membership: { what: 'A gym, sports club, association or union membership.', examples: ['Basic-Fit', 'ANWB', 'FNV'] },
  savings_transfer: { what: "Money the account holder moves to or from their own savings or investment account.", examples: ['Oranje Spaarrekening', 'Periodieke overboeking spaarrekening'] },
  transfer_to_person: { what: 'Money sent to or received from a private person, including a payment request such as Tikkie, for sharing costs, rent between housemates, pocket money or gifts.', not_for: 'rent paid to a landlord company (housing)', examples: ['Tikkie', 'Bijdrage', 'Boodschappen huis'] },
  regular_shopping: { what: 'Repeated purchases at a shop or delivery service that the account holder can skip or change any time.', examples: ['Picnic', 'Albert Heijn', 'bol.com'] },
  salary: { what: 'Wages paid by an employer.', not_for: 'holiday allowance (holiday_pay); a year-end bonus (thirteenth_month)', examples: ['Salaris', 'Loon'] },
  holiday_pay: { what: 'The yearly holiday allowance paid by the employer.', examples: ['Vakantiegeld', 'Vakantietoeslag'] },
  thirteenth_month: { what: 'A thirteenth-month or year-end bonus paid by the employer.', examples: ['13e maand', 'Eindejaarsuitkering'] },
  benefit_or_allowance: { what: 'A government benefit or allowance, a pension or a student grant.', examples: ['Zorgtoeslag', 'Huurtoeslag', 'Kinderbijslag', 'UWV', 'SVB'] },
  other: 'None of the above, or the name and descriptions do not say.',
};

const pick = (kinds: readonly RecurringKind[]) => Object.fromEntries(kinds.map((k) => [k, CRITERIA[k]]));

/** One Choice per candidate over the kinds for its money direction (`state[path].direction`). */
export function kindQuestion(path: string, direction: 'out' | 'in'): Question {
  const facts = `\`${path}.name\` (withheld when it may be a private person), its category \`${path}.category\`, cadence, typical amount in euros, the dates at \`${path}.dates\` and the payment descriptions at \`${path}.descriptions\``;
  return {
    type: 'choice',
    instructions: direction === 'out'
      ? `\`${path}\` is a payment the account holder makes repeatedly from a Dutch bank account: ${facts}. What kind of recurring payment is it?`
      : `\`${path}\` is money the account holder receives repeatedly on a Dutch bank account: ${facts}. What kind of recurring income is it?`,
    criteria: pick(direction === 'out' ? SPEND_KINDS : INCOME_KINDS),
  };
}

/** A Noul per recurring payment (not asked for income): is it a cost the account holder is bound to? */
export function contractualQuestion(path: string): Question {
  return {
    type: 'noul',
    instructions: `Is \`${path}\` a contractual fixed cost: a payment the account holder is bound to by a contract, subscription, policy, loan or law, due every period whether or not they choose to spend?`,
    criteria: {
      true: 'Rent, mortgage, energy, water, phone, internet, insurance, subscriptions, memberships, loan or pay-later instalments, taxes and levies.',
      false: 'Money sent to a person or to own savings, repeated shopping, or anything the account holder can skip without breaking an agreement.',
    },
  };
}

/** The income role a kind at ≥ BAND_ACT sets (spec §2 H1); `salary` competes for the main income by amount. */
export const INCOME_ROLE: Partial<Record<RecurringKind, 'vakantiegeld' | '13e-maand'>> = { holiday_pay: 'vakantiegeld', thirteenth_month: '13e-maand' };
