import { PAYLATER_PROVIDER_LABEL } from '@/normalise/payLater';
import { answerExtras, creditProviderIds, payLaterProviders } from '@/integrations/liabilities/paylater';
import type { ChoiceQuestion, OptionSpec, YesNoQuestion } from '@/integrations/classifier';

// Task 4b: the classifier questions for classification outside mail — a merchant's category, whether a merchant
// is a pay-later or consumer-credit provider, and a receipt line's grocery subcategory — in one file so the wording
// can be reviewed and tuned in one place (docs/classifier.md). Prompts and options are English (the classifier's best
// language); the state stays as the bank or receipt wrote it. Question ids are ours (`m0`, `m0_credit`, `i3`) and
// never reach the model; each question points at the state by path in backticks. One request per batch asks one
// question per merchant or line ("speculative fan-out"). The answers are judged by band() (config/classifier.json):
// applied at act (≥ 0.80); applied with review at ask (≥ 0.50); below, the model or the owner.

/** Logged in llm_calls.prompt_version and on every category or rule set from the answers; bump when wording changes. */
// v2 (28 Sep): an `iban:` merchant without a legal form is sent as NAME_WITHHELD with its cleaned descriptions,
// and its category question points at the descriptions.
// v3 (28 Sep, Jev everywhere): the descriptions also mask the account holder's name in front of an IBAN (a Tikkie
// remittance names the requester), samples.maskHolderBeforeIban.
export const CATEGORISE_JEV_VERSION = 'categorise.jev@v3';
export const PAYLATER_JEV_VERSION = 'paylater.jev@v3';
export const ITEMS_JEV_VERSION = 'itemKinds.jev@v1';
export const SUBCATEGORY_JEV_VERSION = 'subcategory.jev@v1';

// ─── Merchant category ───
// Option ids are taxonomy keys (src/data/seed/taxonomy.json). `unknown` is the none-option: it is never applied.
// `openstaand` is offered (Jev audit, 27 Sep): a pay-later provider's debit filed under `lening` never reached the
// bank-side debt detection. Cash (`contant`) and own transfers are decided by fixed rules before any call.

const SPEND: Record<string, OptionSpec> = {
  boodschappen: { what: 'Supermarkets and food shops for the home.', examples: ['Albert Heijn', 'Jumbo', 'Lidl', 'Picnic'] },
  uiteten: { what: 'Restaurants, cafés and bars.', notFor: 'food delivery (bezorgd); coffee or a snack on the go (koffie)' },
  bezorgd: { what: 'Food delivery and takeaway.', examples: ['Thuisbezorgd', 'Uber Eats'] },
  koffie: { what: 'Coffee bars, bakeries and snacks on the go.', examples: ['Coffee Company', 'Starbucks'] },
  vervoer: { what: 'Fuel, car costs and taxis.', examples: ['Shell', 'Tango', 'Uber'] },
  ov: { what: 'Train, bus, tram and metro.', examples: ['NS', 'GVB', 'OV-chipkaart'] },
  parkeren: { what: 'Parking garages and parking apps.', examples: ['Q-Park', 'EasyPark'] },
  kleding: { what: 'Clothes and shoes.', examples: ['Zara', 'H&M'] },
  verzorging: { what: 'Drugstores, hairdressers and cosmetics.', notFor: 'a pharmacy (gezondheid)', examples: ['Kruidvat', 'Etos'] },
  gezondheid: { what: 'Pharmacy, doctor, dentist and physiotherapy.' },
  huishouden: { what: 'Household goods, furniture and DIY.', examples: ['Action', 'IKEA', 'Gamma'] },
  elektronica: { what: 'Electronics and appliances.', examples: ['Coolblue', 'MediaMarkt'] },
  vermaak: { what: 'Cinema, events, games and going out.', examples: ['Pathé'] },
  hobby: { what: 'Hobby supplies and courses.' },
  cadeaus: { what: 'Presents and donations.' },
  vakantie: { what: 'Trips, hotels and flights.', examples: ['Booking.com', 'KLM'] },
  wonen: { what: 'Rent, mortgage and service costs for the home.' },
  energie: { what: 'Electricity and gas.', examples: ['Eneco', 'Vattenfall', 'Essent'] },
  water: { what: 'The drinking water company.', examples: ['Vitens', 'Evides'] },
  'internet-tv': { what: 'Home internet and television.', examples: ['Ziggo', 'KPN'] },
  telefoon: { what: 'Mobile phone subscription.' },
  zorgverzekering: { what: 'Basic and supplementary health insurance.', examples: ['CZ', 'Zilveren Kruis'] },
  verzekeringen: { what: 'Car, home contents, liability and other insurance.', notFor: 'health insurance (zorgverzekering)' },
  abonnementen: { what: 'Streaming, software and other recurring services.', examples: ['Netflix', 'Spotify'] },
  sportschool: { what: 'Gym and sports club memberships.', examples: ['Basic-Fit'] },
  kinderopvang: { what: 'Daycare and after-school care.' },
  lening: { what: 'Repayments of a student loan, mortgage-free personal loan or other fixed-term loan.', notFor: 'buy-now-pay-later or credit-card instalments (openstaand)', examples: ['DUO'] },
  openstaand: { what: 'Instalments paid to a buy-now-pay-later or consumer-credit provider, or a credit-card bill.', notFor: 'a student loan (lening); a shop paid directly', examples: [...payLaterProviders().map((p) => p.name), 'ICS'] },
  belastingen: { what: 'National tax, municipal and water board levies, fines.', examples: ['Belastingdienst', 'Gemeente', 'CJIB'] },
  sparen: { what: 'Money moved to a savings or investment account.' },
  overboeking: { what: 'Money sent to a private person or moved between own accounts.', examples: ['Tikkie'] },
  overig: { what: 'A business that fits no other category.' },
  unknown: 'The name alone does not say what this is, or it is a payment intermediary (iDEAL, Mollie, Adyen, PayPal, Buckaroo).',
};

const INCOME: Record<string, OptionSpec> = {
  inkomen: { what: 'Wages from an employer, or other income.' },
  vakantiegeld: { what: 'Holiday allowance paid by the employer.' },
  'dertiende-maand': { what: 'A thirteenth-month bonus.' },
  toeslagen: { what: 'Government allowances such as zorgtoeslag or huurtoeslag.', examples: ['Belastingdienst/Toeslagen'] },
  terugbetaling: { what: 'Money returned by a shop, service or insurer.', examples: ['Bol.com refund'] },
  sparen: { what: 'Money coming back from a savings or investment account.' },
  overboeking: { what: 'Money received from a private person or from an own account.', examples: ['Tikkie'] },
  correctie: { what: 'A reversed or corrected booking.' },
  overig: { what: 'Any other money coming in.' },
  unknown: 'The name alone does not say what this is.',
};

export type Direction = 'out' | 'in';
export const CATEGORY_OPTIONS: Record<Direction, Record<string, OptionSpec>> = { out: SPEND, in: INCOME };

/**
 * The payee sent for a merchant keyed by a counterparty IBAN (`iban:`) whose name carries no legal form
 * (isBusinessName): the bank's counterparty name may be a private person's, so the classifier gets this placeholder and the
 * PII-stripped descriptions instead.
 */
export const NAME_WITHHELD = '(name withheld)';

/**
 * One Choice per merchant over the categories for its money direction: the name at `state[id]`, or for a
 * withheld name (an `iban:` key) the descriptions at `state[id].descriptions`.
 */
export function categoryQuestion(id: string, direction: Direction, withheld = false): ChoiceQuestion {
  const who = withheld
    ? `\`${id}.descriptions\` are payment descriptions on a Dutch bank statement for one counterparty (its name is withheld)`
    : `\`${id}\` is the name of a counterparty on a Dutch bank statement`;
  return {
    kind: 'choice',
    prompt: direction === 'out'
      ? `${who} that the account holder paid. Which spending category does it belong to?`
      : `${who} that paid money to the account holder. Which kind of income is it?`,
    options: CATEGORY_OPTIONS[direction],
  };
}

// ─── Merchant subcategory (M7, Jev everywhere) ───
// After the classifier files a merchant under a category with subcategories (src/data/seed/subcategories.ts), one
// Choice over that category's subcategories, with the same state as the category question. Option ids are English
// slugs mapped to the Dutch names the data model stores; `unknown` is the none-option. Applied at act only (the
// eating-out split reads it); below, no subcategory, as before.

export const SUBCATEGORY_OPTIONS: Record<string, Record<string, { sub: string; criterion: OptionSpec }>> = {
  uiteten: {
    restaurant: { sub: 'Restaurant', criterion: { what: 'A restaurant with table service.', examples: ['Restaurant De Haven', 'Loetje'] } },
    cafe: { sub: 'Café', criterion: { what: 'A café, pub or bar.', examples: ['Café De Zwaan', 'Proeflokaal'] } },
    fast_food: { sub: 'Fastfood', criterion: { what: 'Fast food and snack bars.', examples: ["McDonald's", 'Burger King', 'FEBO', 'Snackbar'] } },
    delivery: { sub: 'Bezorging', criterion: { what: 'Meals ordered for delivery or takeaway.', examples: ['Thuisbezorgd', 'Uber Eats'] } },
  },
  vervoer: {
    fuel: { sub: 'Brandstof', criterion: { what: 'Fuel stations and car charging.', examples: ['Shell', 'Tango', 'TinQ', 'Fastned'] } },
    public_transport: { sub: 'OV', criterion: { what: 'Train, bus, tram and metro.', examples: ['NS', 'GVB', 'Arriva'] } },
    parking: { sub: 'Parkeren', criterion: { what: 'Parking garages and parking apps.', examples: ['Q-Park', 'EasyPark'] } },
    taxi: { sub: 'Taxi', criterion: { what: 'Taxis and ride hailing.', examples: ['Uber', 'TCA'] } },
  },
};

/** One Choice for the merchant at `state[id]` over the subcategories of `category` (a SUBCATEGORY_OPTIONS key). */
export function subcategoryQuestion(id: string, category: string, withheld = false): ChoiceQuestion {
  const who = withheld ? `\`${id}.descriptions\` are payment descriptions for one counterparty (its name is withheld)` : `\`${id}\` is a counterparty on a Dutch bank statement`;
  return {
    kind: 'choice',
    prompt: `${who}, filed under the spending category "${category}". Which kind of place is it?`,
    options: { ...Object.fromEntries(Object.entries(SUBCATEGORY_OPTIONS[category]).map(([k, v]) => [k, v.criterion])), unknown: 'The name alone does not say.' },
  };
}

// ─── Pay later / consumer credit ───
// Asked for every new debit merchant: a yes/no (is it a pay-later or credit provider being repaid in instalments)
// and a Choice naming the provider. The state per merchant is its display name (NAME_WITHHELD for an `iban:` key
// whose name carries no legal form: it may be a private person's), two PII-stripped descriptions, and its latest amounts and dates — never
// an IBAN or a person's name. A pay-later provider shows in the descriptions and creditor id.

export const CREDIT_PROVIDERS: readonly string[] = [...creditProviderIds(), ...answerExtras()];
export type CreditProvider = string;
/** The liability label per provider (its lowercase is the liability's provider key); the rest keep the merchant's name. */
export const PROVIDER_LABEL: Record<string, string | undefined> = PAYLATER_PROVIDER_LABEL;

export function creditQuestion(id: string): YesNoQuestion {
  return {
    kind: 'yesno',
    prompt: `Is \`${id}.payee\` a buy-now-pay-later or consumer-credit provider being repaid in instalments? Use \`${id}.descriptions\` and \`${id}.payments\` (date and amount in euros, negative is paid).`,
    yes: 'The account holder repays a pay-later purchase, an instalment plan, a revolving credit or a credit card to this provider.',
    no: 'A shop, service, utility, government body, loan for study or housing, or a private person.',
  };
}

// The wording per provider; a provider with none here is described by its name alone.
const PROVIDER_HINT: Record<string, OptionSpec> = {
  klarna: { what: 'Klarna.', examples: ['Klarna Bank AB', 'KLARNA'] },
  riverty: { what: 'Riverty, formerly Arvato Financial Solutions.', notFor: 'AfterPay branding (afterpay)' },
  in3: { what: 'in3 (pay in three parts).' },
};

export function providerQuestion(id: string): ChoiceQuestion<CreditProvider> {
  return {
    kind: 'choice',
    prompt: `Which pay-later or credit provider is \`${id}.payee\`? Use \`${id}.descriptions\` too.`,
    options: {
      ...Object.fromEntries(payLaterProviders().filter((p) => p.jevProvider).map((p) => [p.id, PROVIDER_HINT[p.id] ?? { what: `${p.name}.` }])),
      credit_card: { what: 'A credit-card issuer billing the monthly statement.', examples: ['ICS', 'International Card Services', 'American Express'] },
      other_credit: { what: 'Another consumer-credit or instalment provider.', examples: ['Santander Consumer Finance', 'Freo'] },
      none: 'Not a pay-later or credit provider.',
    },
  };
}

// ─── Receipt line subcategory ───
// The 17 grocery subcategories (src/data/seed/subcategories.ts); the item kind is derived with itemKindOf. Option
// ids are English slugs mapped to the Dutch subcategory names the data model stores; `unknown` (Onbekend) is the
// none-option and is never applied from the classifier.

export const ITEM_OPTIONS: Record<string, { sub: string; criterion: OptionSpec }> = {
  fruit: { sub: 'Fruit', criterion: { what: 'Fresh fruit.', examples: ['bananen', 'appels'] } },
  vegetables: { sub: 'Groente', criterion: { what: 'Fresh vegetables, potatoes, herbs and salad.', examples: ['komkommer', 'aardappelen'] } },
  dairy_eggs: { sub: 'Zuivel & eieren', criterion: { what: 'Milk, yoghurt, cheese, butter and eggs.', examples: ['HV melk', 'jong belegen kaas', 'eieren'] } },
  meat_fish: { sub: 'Vlees & vis', criterion: { what: 'Meat, poultry, fish and meat substitutes.', examples: ['kipfilet', 'gehakt', 'zalm'] } },
  bread: { sub: 'Brood', criterion: { what: 'Bread, rolls and bakery bread.', notFor: 'cake or biscuits (snacks_sweets)', examples: ['volkoren brood', 'croissants'] } },
  pantry: { sub: 'Voorraad', criterion: { what: 'Shelf-stable food: pasta, rice, tins, sauces, spreads, oil, flour, cereals.', examples: ['spaghetti', 'pindakaas', 'hagelslag'] } },
  frozen: { sub: 'Diepvries', criterion: { what: 'Frozen food other than ice cream.', notFor: 'ice cream (snacks_sweets); frozen pizza (ready_meals)' } },
  snacks_sweets: { sub: 'Snacks & zoet', criterion: { what: 'Crisps, chocolate, biscuits, sweets, cake and ice cream.', examples: ['paprika chips', 'stroopwafels'] } },
  soft_drinks_coffee: { sub: 'Frisdrank & koffie', criterion: { what: 'Soft drinks, juice, water, coffee and tea.', notFor: 'beer, wine or spirits (alcohol)', examples: ['cola', 'jus d\'orange', 'koffiebonen'] } },
  alcohol: { sub: 'Alcohol', criterion: { what: 'Beer, wine and spirits.', examples: ['Heineken', 'rode wijn'] } },
  ready_meals: { sub: 'Kant-en-klaar', criterion: { what: 'Ready meals, meal salads, pizza and meal kits.', examples: ['maaltijdsalade', 'pizza margherita'] } },
  household: { sub: 'Huishouden', criterion: { what: 'Cleaning products, detergent, toilet paper, bin bags and foil.', examples: ['wasmiddel', 'toiletpapier'] } },
  personal_care: { sub: 'Verzorging', criterion: { what: 'Shampoo, soap, toothpaste, deodorant and cosmetics.' } },
  baby_pet: { sub: 'Baby & huisdier', criterion: { what: 'Nappies, baby food and pet food or supplies.', examples: ['luiers', 'kattenvoer'] } },
  non_food: { sub: 'Non-food', criterion: { what: 'Other things that are not food: flowers, batteries, magazines, kitchenware.' } },
  deposit_discount: { sub: 'Statiegeld & korting', criterion: { what: 'A bottle deposit, a deposit return or a discount line.', examples: ['statiegeld', 'bonus korting'] } },
  unknown: { sub: 'Onbekend', criterion: 'The line is unreadable or does not say what was bought.' },
};

/** One Choice for the receipt line at `state[id]`, read with the store at `state.store`. */
export function itemQuestion(id: string): ChoiceQuestion {
  return {
    kind: 'choice',
    prompt: `\`${id}\` is a line on a Dutch supermarket receipt from \`store\`, often abbreviated (HV = halfvolle, BIO = biologisch, ST = stuks). Which grocery subcategory is the item in?`,
    options: Object.fromEntries(Object.entries(ITEM_OPTIONS).map(([k, v]) => [k, v.criterion])),
  };
}

/** Largest fan-out per request: well under the 64k-token context with 100 short names. */
export const MAX_QUESTIONS = 100;
