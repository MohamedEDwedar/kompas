import type { ChoiceQuestion, OptionSpec } from '@/integrations/classifier';
import { payLaterProviders } from '@/integrations/liabilities/paylater';

// H1 (Jev everywhere, spec §2): the classifier questions about a recurring payment or income the detector found, in
// one file so the wording can be reviewed and tuned in one place. Prompts and options are English (the classifier's
// best language); the state stays as the bank wrote it. Question ids are ours (`r0`, `r0_contract`) and never reach
// the model; each question points at its candidate by path. The answers are judged by band('recurringKind', …)
// (config/classifier.json): act ≥ 0.80; ask the owner 0.50–0.80 (the confirm queue); below, ignored.
//
// State per candidate (`state.r<n>`): { name, direction, category, cadence, amount, dates, descriptions } — the
// payee name (withheld when it may be a private person's), the category key, the cadence, the median amount in
// euros, the latest dates and two PII-stripped descriptions. Never an IBAN or a person's name.

/** llm_calls task and bands of these questions. A candidate's "sure" flag needs its kind answer at act (spec §2 H1). */
export { RECURRING_TASK } from '@/engine/classifierTasks';

/** Logged in llm_calls.prompt_version and kept with each cached answer; bump when wording or options change. */
export const RECURRING_JEV_VERSION = 'recurring.jev@v2';

/** The latest dates sent per candidate: enough to see the rhythm, not a statement. */
export const DATES_SHOWN = 6;

export const SPEND_KINDS = ['subscription', 'utility_telecom', 'insurance', 'housing', 'loan_or_pay_later', 'tax_or_levy', 'membership', 'savings_transfer', 'transfer_to_person', 'regular_shopping', 'other'] as const;
export const INCOME_KINDS = ['salary', 'holiday_pay', 'thirteenth_month', 'benefit_or_allowance', 'savings_transfer', 'transfer_to_person', 'other'] as const;
export type RecurringKind = (typeof SPEND_KINDS)[number] | (typeof INCOME_KINDS)[number];

/**
 * Payments of these kinds are not fixed costs: at act they are not proposed (spec §2 H1, Review Focus 1 —
 * a monthly Tikkie to a housemate). Below, they are proposed as today and the owner decides.
 */
export const NOT_A_FIXED_COST: ReadonlySet<RecurringKind> = new Set<RecurringKind>(['transfer_to_person', 'savings_transfer', 'regular_shopping']);

const OPTIONS: Record<RecurringKind, OptionSpec> = {
  subscription: { what: 'A streaming, software, news, box or other service subscription.', notFor: 'a gym or club (membership); phone or internet (utility_telecom)', examples: ['Netflix', 'Spotify', 'NRC', 'HelloFresh'] },
  utility_telecom: { what: 'Energy, water, mobile phone, home internet or television.', examples: ['Vattenfall', 'Eneco', 'Vitens', 'Ziggo', 'KPN', 'Odido'] },
  insurance: { what: 'An insurance premium: health, car, home contents, liability, travel or other.', examples: ['Zilveren Kruis', 'Centraal Beheer', 'FBTO'] },
  housing: { what: 'Rent, mortgage or service costs for the home.', examples: ['Woonstichting', 'huur', 'hypotheek'] },
  loan_or_pay_later: { what: 'A loan repayment, a buy-now-pay-later or instalment plan, or a credit-card bill.', examples: ['DUO', ...payLaterProviders().filter((p) => p.paths.includes('bank_inference')).map((p) => p.name), 'Termijn 3 van 6'] },
  tax_or_levy: { what: 'National tax, municipal or water board levies.', examples: ['Belastingdienst', 'Gemeente', 'Waterschap'] },
  membership: { what: 'A gym, sports club, association or union membership.', examples: ['Basic-Fit', 'ANWB', 'FNV'] },
  savings_transfer: { what: "Money the account holder moves to or from their own savings or investment account.", examples: ['Oranje Spaarrekening', 'Periodieke overboeking spaarrekening'] },
  transfer_to_person: { what: 'Money sent to or received from a private person, including a payment request such as Tikkie, for sharing costs, rent between housemates, pocket money or gifts.', notFor: 'rent paid to a landlord company (housing)', examples: ['Tikkie', 'Bijdrage', 'Boodschappen huis'] },
  regular_shopping: { what: 'Repeated purchases at a shop or delivery service that the account holder can skip or change any time.', examples: ['Picnic', 'Albert Heijn', 'bol.com'] },
  salary: { what: 'Wages paid by an employer.', notFor: 'holiday allowance (holiday_pay); a year-end bonus (thirteenth_month)', examples: ['Salaris', 'Loon'] },
  holiday_pay: { what: 'The yearly holiday allowance paid by the employer.', examples: ['Vakantiegeld', 'Vakantietoeslag'] },
  thirteenth_month: { what: 'A thirteenth-month or year-end bonus paid by the employer.', examples: ['13e maand', 'Eindejaarsuitkering'] },
  benefit_or_allowance: { what: 'A government benefit or allowance, a pension or a student grant.', examples: ['Zorgtoeslag', 'Huurtoeslag', 'Kinderbijslag', 'UWV', 'SVB'] },
  other: 'None of the above, or the name and descriptions do not say.',
};

const pick = (kinds: readonly RecurringKind[]) => Object.fromEntries(kinds.map((k) => [k, OPTIONS[k]])) as Record<RecurringKind, OptionSpec>;

/** One Choice per candidate over the kinds for its money direction (`state[path].direction`). */
export function kindQuestion(path: string, direction: 'out' | 'in'): ChoiceQuestion<RecurringKind> {
  const facts = `\`${path}.name\` (withheld when it may be a private person), its category \`${path}.category\`, cadence, typical amount in euros, the dates at \`${path}.dates\` and the payment descriptions at \`${path}.descriptions\``;
  return {
    kind: 'choice',
    prompt: direction === 'out'
      ? `\`${path}\` is a payment the account holder makes repeatedly from a Dutch bank account: ${facts}. What kind of recurring payment is it?`
      : `\`${path}\` is money the account holder receives repeatedly on a Dutch bank account: ${facts}. What kind of recurring income is it?`,
    options: pick(direction === 'out' ? SPEND_KINDS : INCOME_KINDS),
  };
}

/** The contracts Plan → Contracts suggests for a fixed cost (v2 replaced v1's contractual yes/no, Oct 2026). */
export const CONTRACT_GUESSES = ['energy', 'health_insurance', 'phone', 'internet', 'other_insurance', 'other_contract', 'none'] as const;
export type ContractGuess = (typeof CONTRACT_GUESSES)[number];

/** A Choice per recurring payment (not asked for income): is it a contract the account holder can end or switch, and which? */
export function contractQuestion(path: string): ChoiceQuestion<ContractGuess> {
  return {
    kind: 'choice',
    prompt: `Is \`${path}\` paid under a contract the account holder can end or switch at the end of its term, and if so, which kind of contract?`,
    options: {
      energy: { what: 'Electricity or gas supply.', examples: ['Vattenfall', 'Eneco', 'Essent', 'Budget Energie'] },
      health_insurance: { what: 'The basic or supplementary health insurance premium (zorgverzekering).', examples: ['Zilveren Kruis', 'CZ', 'VGZ', 'Menzis'] },
      phone: { what: 'A mobile phone plan.', examples: ['Odido', 'Vodafone', 'Simyo', 'Lebara'] },
      internet: { what: 'Home internet or television.', examples: ['Ziggo', 'KPN', 'Delta'] },
      other_insurance: { what: 'Any other insurance: car, home contents, liability, travel, legal aid or funeral.', examples: ['Centraal Beheer', 'Interpolis', 'Univé'] },
      other_contract: { what: 'Another contract with a term or a notice period: a lease, a gym or a subscription with a minimum term.', examples: ['Basic-Fit', 'Lease Plan'] },
      none: 'Not a contract to manage: water, taxes and levies, rent or mortgage, loan instalments, money to a person or own savings, shopping, or a service cancelled any time.',
    },
  };
}

/** The income role a kind at act sets (spec §2 H1); `salary` competes for the main income by amount. */
export const INCOME_ROLE: Partial<Record<RecurringKind, 'vakantiegeld' | '13e-maand'>> = { holiday_pay: 'vakantiegeld', thirteenth_month: '13e-maand' }; // not a category key
