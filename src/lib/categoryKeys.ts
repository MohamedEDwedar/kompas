// Every taxonomy key (src/data/seed/taxonomy.json) that code refers to, by an English name: one place, so a rename is
// one edit. A test pins each to the seed and bans the literals everywhere else (prompts, schema, i18n ids and the demo
// fixture are exempt: they spell the vocabulary, they do not look a category up).
export const CATEGORY_KEY = {
  groceries: 'boodschappen', eatingOut: 'uiteten', delivery: 'bezorgd', coffee: 'koffie', transport: 'vervoer', clothing: 'kleding',
  other: 'overig', income: 'inkomen', outstanding: 'openstaand', subscriptions: 'abonnementen', housing: 'wonen', insurance: 'verzekeringen',
  savings: 'sparen', energy: 'energie', water: 'water', internetTv: 'internet-tv', phone: 'telefoon', healthInsurance: 'zorgverzekering',
  gym: 'sportschool', childcare: 'kinderopvang', loan: 'lening', taxes: 'belastingen', publicTransport: 'ov', parking: 'parkeren',
  personalCare: 'verzorging', health: 'gezondheid', household: 'huishouden', electronics: 'elektronica', entertainment: 'vermaak',
  hobby: 'hobby', gifts: 'cadeaus', holiday: 'vakantie', cash: 'contant', holidayPay: 'vakantiegeld', thirteenthMonth: 'dertiende-maand',
  allowances: 'toeslagen', refund: 'terugbetaling', transfer: 'overboeking', correction: 'correctie',
} as const;

export type CategoryKey = (typeof CATEGORY_KEY)[keyof typeof CATEGORY_KEY];
