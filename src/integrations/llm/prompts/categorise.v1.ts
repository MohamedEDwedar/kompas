import { z } from 'zod';
import type { ChatMessage } from '../types';

// Merchant categorisation (build spec §27.2). Every result stored from it carries PROMPT_VERSION.
// v2 (Task 4b review, 27 Sep): Buy-now-pay-later (`openstaand`) is offered and Klarna, Riverty, in3, AfterPay,
// Billink and ICS go there instead of "Loan repayment", so bank-side debt detection also works without TypeSafe.
// v3 (28 Sep, Jev everywhere): the samples also mask the account holder's name in front of an IBAN (Tikkie).
export const PROMPT_VERSION = 'categorise@v3';

// The model sees phone spec §10.4's English category names; each maps to a taxonomy key. Several names can
// share a key where the taxonomy has one category for them (Salary and Other income → inkomen).
export const CATEGORIES: { name: string; key: string; definition: string }[] = [
  { name: 'Salary', key: 'inkomen', definition: 'wages from an employer' },
  { name: 'Vakantiegeld', key: 'vakantiegeld', definition: 'holiday allowance paid by the employer' },
  { name: '13e maand', key: 'dertiende-maand', definition: 'thirteenth-month bonus' },
  { name: 'Toeslagen', key: 'toeslagen', definition: 'government allowances (zorgtoeslag, huurtoeslag)' },
  { name: 'Other income', key: 'inkomen', definition: 'any other money coming in' },
  { name: 'Refund', key: 'terugbetaling', definition: 'money returned by a shop or service' },
  { name: 'Rent/Mortgage', key: 'wonen', definition: 'rent, mortgage and service costs for the home' },
  { name: 'Energy', key: 'energie', definition: 'electricity and gas' },
  { name: 'Water', key: 'water', definition: 'drinking water company' },
  { name: 'Internet/TV', key: 'internet-tv', definition: 'home internet and television' },
  { name: 'Phone', key: 'telefoon', definition: 'mobile phone subscription' },
  { name: 'Health insurance', key: 'zorgverzekering', definition: 'basic and supplementary health insurance' },
  { name: 'Other insurance', key: 'verzekeringen', definition: 'car, home contents, liability and other insurance' },
  { name: 'Subscriptions', key: 'abonnementen', definition: 'streaming, software and other recurring services' },
  { name: 'Gym', key: 'sportschool', definition: 'gym and sports club memberships' },
  { name: 'Childcare', key: 'kinderopvang', definition: 'daycare and after-school care' },
  { name: 'Loan repayment', key: 'lening', definition: 'student loan and other fixed-term loan repayments' },
  { name: 'Buy-now-pay-later', key: 'openstaand', definition: 'buy-now-pay-later / instalments outstanding: Klarna, Riverty, in3, AfterPay, Billink, credit-card bills' },
  { name: 'Taxes/Municipal', key: 'belastingen', definition: 'national tax, municipal and water board levies, fines' },
  { name: 'Groceries', key: 'boodschappen', definition: 'supermarkets and food shops for home' },
  { name: 'Eating out', key: 'uiteten', definition: 'restaurants, cafés and bars' },
  { name: 'Takeaway/Delivery', key: 'bezorgd', definition: 'food delivery and takeaway' },
  { name: 'Coffee/Snacks', key: 'koffie', definition: 'coffee bars, bakeries and snacks on the go' },
  { name: 'Transport/Fuel', key: 'vervoer', definition: 'fuel, car costs and taxis' },
  { name: 'Public transport', key: 'ov', definition: 'train, bus, tram and metro' },
  { name: 'Parking', key: 'parkeren', definition: 'parking garages and parking apps' },
  { name: 'Clothing', key: 'kleding', definition: 'clothes and shoes' },
  { name: 'Personal care', key: 'verzorging', definition: 'drugstores, hairdressers and cosmetics' },
  { name: 'Health/Pharmacy', key: 'gezondheid', definition: 'pharmacy, doctor, dentist and physiotherapy' },
  { name: 'Household/Home', key: 'huishouden', definition: 'household goods, furniture and DIY' },
  { name: 'Electronics', key: 'elektronica', definition: 'electronics and appliances' },
  { name: 'Entertainment', key: 'vermaak', definition: 'cinema, events, games and going out' },
  { name: 'Hobbies', key: 'hobby', definition: 'hobby supplies and courses' },
  { name: 'Gifts', key: 'cadeaus', definition: 'presents and donations' },
  { name: 'Travel/Holiday', key: 'vakantie', definition: 'trips, hotels and flights' },
  { name: 'Cash withdrawal', key: 'contant', definition: 'cash taken from an ATM' },
  { name: 'Other', key: 'overig', definition: 'anything that fits no other category' },
  { name: 'Savings transfer', key: 'sparen', definition: 'money moved to savings' },
  { name: 'Internal transfer', key: 'overboeking', definition: 'money moved between own accounts or to a person via Tikkie' },
  { name: 'Reversal/Correction', key: 'correctie', definition: 'reversed or corrected bookings' },
];
export const CATEGORY_NAMES = [...CATEGORIES.map((c) => c.name), 'unknown'] as const;
export const keyForCategoryName = (name: string): string | null => CATEGORIES.find((c) => c.name === name)?.key ?? null;

export const CategoriseSchema = z.array(
  z.object({
    merchant_key: z.string(),
    display_name: z.string().transform((s) => s.trim().slice(0, 40)),
    category: z.string().refine((c) => (CATEGORY_NAMES as readonly string[]).includes(c), { message: 'category must be one of CATEGORIES or "unknown"' }),
    subcategory: z.string().nullable().optional().transform(() => null),
    confidence: z.number().min(0).max(1),
  }),
);
export type CategoriseRow = z.infer<typeof CategoriseSchema>[number];

// Twelve Dutch examples (build spec §27.6's golden set replaces them in Phase 8's refresh job).
export const EXAMPLES: CategoriseRow[] = [
  { merchant_key: 'name:COFFEE COMPANY', display_name: 'Coffee Company', category: 'Coffee/Snacks', subcategory: null, confidence: 0.95 },
  { merchant_key: 'name:ALBERT HEIJN', display_name: 'Albert Heijn', category: 'Groceries', subcategory: null, confidence: 0.99 },
  { merchant_key: 'name:THUISBEZORGD.NL', display_name: 'Thuisbezorgd', category: 'Takeaway/Delivery', subcategory: null, confidence: 0.97 },
  { merchant_key: 'name:Q-PARK', display_name: 'Q-Park', category: 'Parking', subcategory: null, confidence: 0.96 },
  { merchant_key: 'name:KRUIDVAT', display_name: 'Kruidvat', category: 'Personal care', subcategory: null, confidence: 0.9 },
  { merchant_key: 'name:NS GROEP', display_name: 'NS', category: 'Public transport', subcategory: null, confidence: 0.98 },
  { merchant_key: 'name:SHELL', display_name: 'Shell', category: 'Transport/Fuel', subcategory: null, confidence: 0.97 },
  { merchant_key: 'name:ENECO', display_name: 'Eneco', category: 'Energy', subcategory: null, confidence: 0.98 },
  { merchant_key: 'name:CZ ZORGVERZEKERINGEN', display_name: 'CZ', category: 'Health insurance', subcategory: null, confidence: 0.97 },
  { merchant_key: 'name:BELASTINGDIENST', display_name: 'Belastingdienst', category: 'Taxes/Municipal', subcategory: null, confidence: 0.97 },
  { merchant_key: 'name:PAYPAL EUROPE', display_name: 'PayPal', category: 'unknown', subcategory: null, confidence: 0.3 },
  { merchant_key: 'name:J. DE VRIES', display_name: 'J. de Vries', category: 'Other', subcategory: null, confidence: 0.5 },
];

// Build spec §27.2, with v2's Buy-now-pay-later rule.
const SYSTEM = `You classify Dutch bank transaction counterparties into a fixed category list for a personal budgeting app.
You will receive a JSON array of merchants. For each, choose exactly one category from CATEGORIES.
Rules:
- Use the merchant's business, not the payment method. "iDEAL", "Mollie", "Adyen", "PayPal", "Buckaroo" are intermediaries: if the real merchant is not evident, return "unknown".
- Supermarkets (Albert Heijn, Jumbo, Lidl, Aldi, Plus, Dirk, Coop, Spar, Vomar, Hoogvliet) → "Groceries" even for small amounts.
- "Kruidvat", "Etos", "Trekpleister" → "Personal care" unless the sample says pharmacy → "Health/Pharmacy".
- Fuel brands (Shell, BP, TinQ, Tango, Esso, Total) → "Transport/Fuel". NS, GVB, RET, HTM, OV‑chipkaart → "Public transport".
- Direct debits from insurers with "zorg" → "Health insurance"; other insurers → "Other insurance".
- Energy: Eneco, Vattenfall, Essent, Greenchoice, Budget Energie → "Energy". Water: Brabant Water, Vitens, Evides → "Water".
- Government: Belastingdienst, gemeente, waterschap, CJIB → "Taxes/Municipal". DUO → "Loan repayment".
- Klarna, Riverty, in3, AfterPay, Billink, ICS (credit card) → "Buy-now-pay-later", never "Loan repayment".
- Transfers to the owner's own IBANs are pre‑filtered; if a counterparty is a person's name, return "Other" with confidence ≤ 0.6.
- display_name: the brand as a customer would say it ("Albert Heijn", not "ALBERT HEIJN 1234 VEGHEL").
Return only JSON matching the schema.`;

const SCHEMA = '[{"merchant_key":string,"display_name":string,"category":string,"subcategory":string|null,"confidence":number}]';

export function buildCategoriseMessages(i: { categories: { name: string; key: string; definition: string }[]; merchants: { merchant_key: string; samples: string[]; typical_amount_cents: number; count: number }[]; examples: CategoriseRow[] }): ChatMessage[] {
  const categories = i.categories.map((c) => ({ name: c.name, definition: c.definition }));
  return [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: `CATEGORIES: ${JSON.stringify(categories)}\nMERCHANTS: ${JSON.stringify(i.merchants)}\nEXAMPLES: ${JSON.stringify(i.examples)}\nSCHEMA: ${SCHEMA}` },
  ];
}
