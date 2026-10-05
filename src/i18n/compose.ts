// Every composed sentence the UI shows is a named function here, so the string audit can list them.
// Each composer builds the English source (English first, docs/superpowers/specs/2026-09-27-english-first-design.md)
// and hands it to tr(); the rule that translates it lives in the prototype (prototype/parts/9-i18n.html,
// 10-extra-i18n.html) and is exported to i18n/patterns.json. English plurals are decided here (a regex replacement
// cannot); the Dutch and Arabic ones are the rules' own. Arguments are English source too: a day label is
// formatDay(iso, 'en') / relativeDay(iso, now, 'en') ("24 Sep", "today"), never an already-translated text.
// A value from the database (a label, a category or goal name) goes in through the NAME placeholder and
// trStored(); a proper name (a shop, a sender, a mail's own title) through VALUE, verbatim.
import { t, tr, trStored, englishOf, hasEntry, isolateAmounts, localizeText } from './index';
import { useSession, type Lang } from '@/state/session';
import { formatCents, formatEuros } from '@/lib/money';
import { sourceNumber } from '@/lib/format';

// Numbers (English first, Task 4): an amount, day or time goes into a sentence already formatted for the language
// (formatCents / formatDay / formatTime with its lang) — tr() reads it back into the source notation to meet its rule and
// shows it in the language's own. A plain decimal or a thousands count goes in as sourceNumber() (the source notation), as
// "1,842" cannot be read back from English. A sentence built here without tr() goes through localizeText() for its digits.
const L = (lang?: Lang): Lang => lang ?? useSession.getState().lang;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
// "1st", "2nd", "3rd", "11th", "24th": the English ordinal the day rules (1|21|31)st … (\d{1,2})th match.
export const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
// A sentence around a database value. When the English sentence with the value's English in place is a dictionary
// entry (the demo's own "Rent, 24 Sep"), it translates whole; otherwise the sentence is translated with NAME in the
// value's place, and the value on its own (trStored: a stored value may be Dutch).
const named = (sentence: string, name: string, lang?: Lang) => {
  const whole = sentence.replace('NAME', () => englishOf(name));
  if (hasEntry(whole)) return tr(whole, lang);
  return isolateAmounts(tr(sentence, lang).replace('NAME', () => trStored(name, lang)), lang ?? useSession.getState().lang);
};
// A proper name or a mail's own title goes into a sentence verbatim: the sentence is translated around the VALUE
// placeholder and the value is put in afterwards, so the token pass never touches it ("Gemeente" stays).
export const verbatim = (sentence: string, value: string, lang: Lang = useSession.getState().lang) => isolateAmounts(tr(sentence, lang).replace('VALUE', () => value), lang);

export const seenTimes = (n: number, lastDay: string, lang?: Lang) => tr(`seen ${n}×, last ${lastDay}`, lang);

export const itemCount = (n: number, lang?: Lang) => tr(`${n} items`, lang);
export const receiptCount = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'receipt', 'receipts')}`, lang);
export const receiptsToCheck = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'receipt', 'receipts')} to check`, lang);
export const wishesToDecide = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'wish', 'wishes')} to decide`, lang);
export const visits = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'visit', 'visits')}`, lang);
export const orders = (n: number, lang?: Lang) => tr(`${n} orders`, lang);
export const sendersFound = (n: number, lang?: Lang) => tr(`${n} senders found`, lang);
export const aliases = (n: number, lang?: Lang) => tr(`${n} aliases`, lang);

export const fixedCostLabel = (label: string, lang?: Lang) => named('fixed cost NAME', label, lang);
export const uncategorised = (n: number, lang?: Lang) => tr(`${n} transactions without a category`, lang);
export const notSeenPeriods = (n: number, lang?: Lang) => tr(`not seen for ${n} periods`, lang);

export const dayOfCycle = (day: number, total: number, lang?: Lang) => tr(`day ${day} of ${total}`, lang);
// Test seam (no production caller): the NL/AR dictionary tests compose through it.
export const stepOf = (step: number, total: number, lang?: Lang) => tr(`Step ${step} of ${total}`, lang);
export const daysLeft = (n: number, lang?: Lang) => tr(`${n} more days`, lang);
export const daysAgo = (n: number, lang?: Lang) => tr(`${n} days ago`, lang);
export const expiresInDays = (n: number, lang?: Lang) => tr(`expires in ${n} days`, lang);
export const decideInDays = (n: number, lower = false, lang?: Lang) => tr(`${lower ? 'decide' : 'Decide'} in ${n} days`, lang);
// Test seam (no production caller): the NL/AR dictionary tests compose through it.
export const daysToPaydayCovered = (n: number, lang?: Lang) => tr(`${n} days to payday. Fixed costs are covered.`, lang);
// kompas-ui-spec.md §4 DayBars / Sky (24 Sep 2026).
export const perDayAverage = (amount: string, lang?: Lang) => tr(`${amount} per day on average`, lang);
export const perDay = (amount: string, lang?: Lang) => tr(`${amount} per day`, lang);
export const daysLeftLower = (n: number, lang?: Lang) => tr(`${n} days left`, lang);
export const todayLower = (lang?: Lang) => tr('today', lang);
export const paceWord = (status: 'fine' | 'tight', lang?: Lang) => tr(status === 'fine' ? 'on track' : 'ahead of pace', lang);
// Breakdown's delta sentence ("+ € 120 ten opzichte van vorige periode"); `amount` is already signed.
export const deltaVsLastPeriod = (amount: string, lang?: Lang) => `${tr(amount, lang)} ${tr('compared with last period', lang)}`;
// The two wrap items of `.fig .m`: "€ 680 of € 1.830" and "paid".
export const paidOf = (paid: string, total: string, lang?: Lang): [string, string] => [tr(`${paid} of ${total}`, lang), tr('paid', lang)];
export const perDayUntilPayday = (amount: string, days: number, lang?: Lang) => tr(`${amount} per day, ${days} days to payday`, lang);
export const updatedAt = (time: string, lang?: Lang) => tr(`updated ${time}`, lang);
// dayLabel is an English day label from formatDay(iso, 'en') (src/lib/dates.ts), e.g. "24 Sep".
export const expectedOn = (dayLabel: string, lang?: Lang) => tr(`expected ${dayLabel}`, lang);

// Today screen (Task 7). dayLabel arguments are English day labels (relativeDay(iso, now, 'en') or
// formatDay(iso, 'en')): the whole English sentence goes to tr(), so a demo value hits its dictionary entry and
// any other value its rule (prototype/parts/10-extra-i18n.html).
export const accountsCount = (n: number, dayLabel?: string, lang?: Lang) =>
  dayLabel ? tr(`${dayLabel} · ${n} ${plural(n, 'account', 'accounts')}`, lang) : tr(`${n} ${plural(n, 'account', 'accounts')}`, lang);
// Test seam (no production caller): the NL/AR dictionary tests compose through it.
export const paydayOn = (dayLabel: string, lang?: Lang) => tr(`payday ${dayLabel}`, lang);
export const belowZero = (cents: number, lang?: Lang) => tr(`You are ${formatCents(cents, { lang: L(lang), whole: true })} below zero this period`, lang);
export const notUpdatedSince = (days: number, lang?: Lang) => tr(days === 1 ? 'not updated for 1 day' : `not updated for ${days} days`, lang);
export const shortfall = (cents: number, lang?: Lang) => tr(`${formatCents(cents, { lang: L(lang), whole: true })} short`, lang);
// label is the commitment's stored label (e.g. "Huur"); dayLabel its English due day.
export const commitmentDue = (label: string, dayLabel: string, lang?: Lang) => named(`NAME, ${dayLabel}`, label, lang);

// Tab and filter badges: "<label> · <count>". Only these labels have a rule.
export type BadgeLabel = 'To check' | 'Active' | 'Proposed' | 'Blocked' | 'E-mail' | 'Fixed costs';
export const tabBadge = (label: BadgeLabel, n: number, lang?: Lang) => tr(`${label} · ${n}`, lang);
export const inboxUnread = (n: number, lang?: Lang) => tr(`Inbox, ${n} unread`, lang);
export const moreItems = (n: number, lang?: Lang) => tr(`… ${n} more`, lang);
// Settings → E-mail's Senders meta ("12 active", closeout #54); rule pair in patterns.json.
export const activeCount = (n: number, lang?: Lang) => tr(`${n} active`, lang);
// Transactions' search-empty state (prototype/parts/7-js.html renderTx()): i18n/patterns.json has a
// real rule for an arbitrary query, so this fully translates for any search text.
export const nothingFoundFor = (q: string, lang?: Lang) => tr(`Nothing found for '${q}'`, lang);

// PaceRuler's accessibility label. Ports a prototype JS-function rule that tr() cannot apply:
// i18n/patterns.json marks /^(.+), (\d+(?:\.\d+)?) of (\d+(?:\.\d+)?) euro, (.+)$/ as the "(function)" sentinel
// (prototype/parts/9-i18n.html, 8-ar.html), so src/i18n/engine.ts skips it at runtime. The category is a stored value.
export const RULER_STATUS_WORD: Record<Lang, Record<'fine' | 'tight' | 'over', string>> = {
  nl: { fine: 'op schema', tight: 'voor op schema', over: 'over' },
  en: { fine: 'on track', tight: 'ahead of pace', over: 'over' },
  ar: { fine: 'على المسار', tight: 'متقدّم', over: 'تجاوز' },
};
export const rulerLabel = (category: string, spentEuros: number, limitEuros: number, status: 'fine' | 'tight' | 'over', lang: Lang = useSession.getState().lang): string => {
  const cat = trStored(category, lang);
  const word = RULER_STATUS_WORD[lang][status];
  if (lang === 'ar') return localizeText(`${cat}، ${spentEuros} من ${limitEuros} يورو، ${word}`, lang);
  if (lang === 'en') return localizeText(`${cat}, ${spentEuros} of ${limitEuros} euro, ${word}`, lang);
  return `${cat}, ${spentEuros} van ${limitEuros} euro, ${word}`;
};

// Check sheet verdict lines (Task 8, prototype/parts/7-js.html runCheck()). Days as the prototype writes them,
// `nl.format(days).replace(',00','')`, in the source notation: tr() shows "2.13" in English, "2,13" in Dutch, "٢٫١٣" in Arabic.
const formatDaysSource = (n: number) => sourceNumber(n, 2).replace(',00', '');
// i18n/patterns.json has a real (non-"(function)") rule for this exact sentence shape in every language,
// so tr() alone would translate any days value correctly — this composer only keeps the Dutch literal out of JSX.
export const daysOfAllowance = (days: number, lang?: Lang) => tr(`That's ${formatDaysSource(days)} days of your daily budget.`, lang);
export const thenPerDay = (amount: string, lang?: Lang) => tr(`Then ${amount} per day until payday.`, lang);
export const thenBelowZero = (amount: string, lang?: Lang) => tr(`You'd then be ${amount} below zero this period.`, lang);

// "X would then be at Y of Z." (prototype/parts/9-i18n.html, 8-ar.html): both sides are "(function)" rules (a category
// lookup, NL_CATS / AR_CATS, the extractor can't serialise), so src/i18n/engine.ts skips them. Ported by hand,
// like rulerLabel. ponytail: unlike the prototype's AR_CATS table, this doesn't gender-agree the Arabic verb
// per category (سيصبح is masculine); upgrade to a per-category table if a native reviewer flags a category.
const CATEGORY_AFTER_TEMPLATE: Record<Lang, (cat: string, after: string, limit: string) => string> = {
  nl: (c, a, l) => `${c} staat dan op ${a} van ${l}.`,
  en: (c, a, l) => `${c} would then be at ${a} of ${l}.`,
  ar: (c, a, l) => `${c} سيصبح ${a} من ${l}.`,
};
export const categoryAfter = (category: string, afterAmount: string, limitAmount: string, lang: Lang = useSession.getState().lang) =>
  localizeText(CATEGORY_AFTER_TEMPLATE[lang](trStored(category, lang), afterAmount, limitAmount), lang);

// HeroExplain's "Per day, N days" row.
export const perDayDays = (days: number, lang?: Lang) => tr(`Per day, ${days} days`, lang);

// IncomeEdit's "Day" field (Task 8): "24th" (the ordinal rules, 10-extra-i18n.html).
export const dayOrdinal = (day: number, lang?: Lang) => tr(ordinal(day), lang);

// Task 9 (Transactions, transaction/receipt detail, CategoryPicker, LinkReceipt).

// "Albert Heijn, 14 items" (TransactionDetail's receipt row, LinkReceipt's rows): a rule for any name and count.
export const receiptItems = (name: string, n: number, lang?: Lang) => tr(`${name}, ${n} items`, lang);

// LinkReceipt's row subtitle ("23 Aug · photo" / "26 Aug · Lidl Plus"): both demo values are dictionary entries; any
// other day/source goes through the token pass (the day and a source word translate, a store name stays).
export const receiptSource = (dayLabel: string, source: string, lang?: Lang) => tr(`${dayLabel} · ${source}`, lang);

// A receipt's source (services/receipts/sourceLabel.ts): the sender or shop name sits in an isolate so a Latin name never reorders an Arabic line.
export const emailSource = (name: string, lang?: Lang) => tr(`Email · ${kept(name)}`, lang);
export const shopSource = (name: string, lang?: Lang) => tr(`Shop · ${kept(name)}`, lang);

// LinkReceipt's subtitle ("Receipts without a transaction, ± 3 days around 24 Aug").
export const receiptsNear = (days: number, dayLabel: string, lang?: Lang) => tr(`Receipts without a transaction, ± ${days} days around ${dayLabel}`, lang);

// TransactionDetail-Commitment's switch row title ("Part of fixed cost: Rent"); label is the commitment's stored label.
export const partOfFixedCost = (label: string, lang?: Lang) => named('Part of fixed cost: NAME', label, lang);

// CategoryPicker's switch row ("Also apply to 14 earlier Albert Heijn transactions"); the merchant verbatim.
export const applyToEarlier = (n: number, merchant: string, lang?: Lang) => verbatim(`Also apply to ${n} earlier VALUE transactions`, merchant, lang);

// CategoryPicker's save toast ("Category Groceries saved, also applied to 14 earlier transactions",
// prototype/parts/7-js.html pickCategory()). i18n/patterns.json's rule for this hardcodes "14" in its own
// regex source (prototype/parts/9-i18n.html) — it is not actually parametrised by count — and both of its
// sides are "(function)" rules (a category lookup, NL_CATS / AR_CATS), skipped by src/i18n/engine.ts. Ported by
// hand; like categoryAfter, this doesn't gender-agree the Arabic verb per category — upgrade to a
// per-category table if a native reviewer flags a specific category.
//
// `n === null` (the "apply to earlier transactions" switch is off) drops the "also applied…" tail —
// the prototype's own pickCategory() never actually reads that switch (it's cosmetic there), and
// neither patterns.json nor either dictionary has a distinct string for this case, so the "no tail"
// half is a plain truncation of the same sentence (not a separate literal), same convention as the
// "with tail" half's own hand-porting.
const CATEGORY_SAVED_TEMPLATE: Record<Lang, (cat: string, n: number | null) => string> = {
  nl: (c, n) => (n == null ? `Categorie ${c} opgeslagen` : `Categorie ${c} opgeslagen, ook toegepast op ${n} eerdere transacties`),
  en: (c, n) => (n == null ? `Category ${c} saved` : `Category ${c} saved, also applied to ${n} earlier transactions`),
  ar: (c, n) => (n == null ? `حُفظت الفئة ${c}` : `حُفظت الفئة ${c}، وطُبّقت أيضًا على ${n} معاملة سابقة`),
};
export const categorySaved = (category: string, n: number | null, lang: Lang = useSession.getState().lang) =>
  localizeText(CATEGORY_SAVED_TEMPLATE[lang](trStored(category, lang), n), lang);

// ReceiptDetail's delete dialog body ("The 14 items disappear from your insights. The transaction stays.").
export const itemsDisappear = (n: number, lang?: Lang) => tr(`The ${n} items disappear from your insights. The transaction stays.`, lang);

// Task 10 (Scan: receipt review, prototype/parts/3-scan-plan.html Screen/ReceiptReview): "Linked to: Lidl € 34,18
// yesterday". day is relativeDay(iso, now, 'en'); the merchant verbatim.
export const linkedTo = (merchant: string, cents: number, day: string, lang?: Lang) =>
  verbatim(`Linked to: VALUE ${formatCents(cents, { lang: L(lang) })} ${day}`, merchant, lang);

// Receipt detail's quiet note (auto-record): "The total and the lines differ by €0,50"; a whole-sentence rule in patterns.json.
export const receiptDiffNote = (cents: number, lang?: Lang) => tr(`The total and the lines differ by ${formatCents(cents, { lang: L(lang) })}`, lang);

// The review screen's item-sum line. i18n/patterns.json has real (non-"(function)") rules for both
// shapes ("^Item sum (.+) ✓$", "^Sum (.+) ≠ total (.+)$"), so these fully translate for any amount.
export const itemSumOk = (cents: number, lang?: Lang) => tr(`Item sum ${formatCents(cents, { lang: L(lang) })} ✓`, lang);
export const itemSumMismatch = (sumCents: number, totalCents: number, lang?: Lang) =>
  tr(`Sum ${formatCents(sumCents, { lang: L(lang) })} ≠ total ${formatCents(totalCents, { lang: L(lang) })}`, lang);
// The mismatch line's second sentence, rendered as its own Txt node (a separate colour from the sum
// itself) — patterns.json's rule for it has no capture group, just a fixed phrase in every language.
export const tapItemToCorrect = (lang?: Lang) => tr('· tap an item to correct', lang);

// The confirm button's toast ("Receipt saved, linked to Lidl € 34,18").
export const receiptSavedLinked = (merchant: string, cents: number, lang?: Lang) =>
  tr(`Receipt saved, linked to ${merchant} ${formatCents(cents, { lang: L(lang) })}`, lang);

// Sheet/ItemEdit's note under the product field: the other items with the same normalised name that the
// correction also changes. One has its own sentence; the demo's "3" is a dictionary literal.
export const alsoAppliedToEarlier = (n: number, lang?: Lang) =>
  n === 1 ? t('also-applied-to-1-earlier-item-with-the-same-nam', lang) : tr(`Also applied to ${n} earlier items with the same name.`, lang);

// Task 11 (Weekly review meta, "7 – 13 Sep"). Same-month range: `startDay` is the bare day-of-month
// (the prototype drops the repeated month name), `endLabel` the full English day label (formatDay(iso, 'en'));
// the token pass translates the month.
export const weekRange = (startDay: string, endLabel: string, lang?: Lang) => tr(`${startDay} – ${endLabel}`, lang);

// Weekly review's "Variable" kv value ("€ 218 of € 253"): spent/limit are already-formatted amount
// strings (formatCents), through the rule ^(€ [\d.,]+) of (€ [\d.,]+)$.
export const ofAmount = (spent: string, limit: string, lang?: Lang) => tr(`${spent} of ${limit}`, lang);

// A pending purchase's instalment plan ("3 × € 34,33 · next 5 Oct", TransactionRow's third line); day is
// formatDay(iso, 'en'). A rule for any count, amount and day (prototype/parts/10-extra-i18n.html).
export const klarnaPlan = (parts: number, partCents: number, day: string, lang?: Lang) =>
  tr(`${parts} × ${formatCents(partCents, { lang: L(lang) })} · next ${day}`, lang);

// A pay-later (Klarna, Riverty, in3) purchase's chip ("Pay later · due 5 Oct"): the order is paid, nothing is in doubt. day = formatDay(iso, 'en').
export const payLaterDue = (day: string, lang?: Lang) => tr(`Pay later · due ${day}`, lang);

// Task 4 (Settings: Banks, Add bank, Bank accounts). None of these have an i18n/patterns.json rule — like
// categoryAfter/categorySaved above, they're hand-ported templates, each verified against the dictionary entry
// the prototype's own demo values produce ("To ING", "You sign in at ING in the browser. …", "Disconnect ABN
// AMRO?", "ING connected, 1 account"), so any other bank (Rabobank, Triodos, ...) reads correctly too.
const TO_BANK_TEMPLATE: Record<Lang, (name: string) => string> = {
  nl: (n) => `Naar ${n}`,
  en: (n) => `To ${n}`,
  ar: (n) => `إلى ${n}`,
};
export const toBank = (name: string, lang: Lang = useSession.getState().lang) => TO_BANK_TEMPLATE[lang](name);

const CONSENT_BODY_TEMPLATE: Record<Lang, (name: string) => string> = {
  nl: (n) => `Je logt in bij ${n} in de browser. Kompas ziet alleen de rekeningen die je daar kiest, 180 dagen.`,
  en: (n) => `You sign in at ${n} in the browser. Kompas only sees the accounts you choose there, 180 days.`,
  ar: (n) => `تسجّل الدخول لدى ${n} في المتصفح. كومباس يرى فقط الحسابات التي تختارها هناك، 180 يومًا.`,
};
export const consentBody = (name: string, lang: Lang = useSession.getState().lang) => localizeText(CONSENT_BODY_TEMPLATE[lang](name), lang);

const DISCONNECT_BANK_TEMPLATE: Record<Lang, (name: string) => string> = {
  nl: (n) => `Verbinding met ${n} verbreken?`,
  en: (n) => `Disconnect ${n}?`,
  ar: (n) => `قطع الاتصال بـ ${n}؟`,
};
export const disconnectBank = (name: string, lang: Lang = useSession.getState().lang) => DISCONNECT_BANK_TEMPLATE[lang](name);

// Phase 5, SettingsBank on real data: "Opens ABN AMRO in the browser" (renew consent) and "Consent valid until
// 12 Mar 2027" from the connection's ISO valid-until; both through their rules.
// Settings → Bank: "You sign in at ING. Kompas only sees your current account, 90 days." (the consent's days left).
export const signInAt = (name: string, days: number, lang?: Lang) => tr(`You sign in at ${name}. Kompas only sees your current account, ${days} ${days === 1 ? 'day' : 'days'}.`, lang);
export const opensInBrowser = (name: string, lang?: Lang) => tr(`Opens ${name} in the browser`, lang);
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const consentValidUntil = (validUntil: string, lang?: Lang) => {
  const [y, m, d] = validUntil.slice(0, 10).split('-').map(Number);
  return tr(`Consent valid until ${d} ${MONTHS_EN[m - 1]} ${y}`, lang);
};
// Plan → Contracts → Suggested: the provider as the fixed cost names it.
export const addContractFor = (provider: string, lang?: Lang) => tr(`Add a contract for ${provider}?`, lang);
// Settings → Backup → Keep history's dialog (dlg-history): names the first day kept (ISO).
export const historyBody = (cutoff: string, lang?: Lang) => {
  const [y, m, d] = cutoff.split('-').map(Number);
  return tr(`Transactions, receipts and purchases from before ${d} ${MONTHS_EN[m - 1]} ${y} are removed from this phone. A backup keeps them.`, lang);
};

// dlg-consent's primary-action toast ("ING connected, 1 account"; its dictionary entry confirms
// the nl/ar word order below). ponytail: the brief only ever calls bankLinked(name, 1) — the Arabic
// n!==1 branch doesn't apply real numeral agreement (dual/3-10 plural/11+ accusative, see
// docs/DECISIONS.md's rule used elsewhere in this file); upgrade to a per-count table like
// expiresInDays/wishesToDecide if a future caller passes a different count.
const BANK_LINKED_TEMPLATE: Record<Lang, (name: string, n: number) => string> = {
  nl: (name, n) => `${name} gekoppeld, ${n} ${plural(n, 'rekening', 'rekeningen')}`,
  en: (name, n) => `${name} connected, ${n} ${plural(n, 'account', 'accounts')}`,
  ar: (name, n) => `رُبط ${name}، ${n === 1 ? 'حساب واحد' : `${n} حسابات`}`,
};
export const bankLinked = (name: string, n: number, lang: Lang = useSession.getState().lang) => localizeText(BANK_LINKED_TEMPLATE[lang](name, n), lang);

// Bank account row's l2 (LtrText, prototype/parts/4-insights-settings.html): ibanMasked and the amount never
// translate (AGENTS.md §3), "updated HH:MM" goes through its rule via updatedAt() above. The lowercase mid-sentence
// "target" has no dictionary entry of its own (only the capitalised field label), so it is hand-ported here.
const GOAL_WORD: Record<Lang, string> = { nl: 'doel', en: 'target', ar: 'الهدف' };
export const accountLine = (ibanMasked: string, time: string, cents: number, goal?: string, lang: Lang = useSession.getState().lang) => {
  const base = `${ibanMasked} · ${updatedAt(time, lang)} · ${formatCents(cents, { lang })}`;
  return localizeText(goal ? `${base} · ${GOAL_WORD[lang]} ${goal}` : base, lang);
};

// Task 6 (Settings: AI/Import/Backup). Sheet/AiTest's misclassified rows ("Groceries → expected Coffee & snacks"):
// got/expected are category labels (stored values), each translated on its own.
export const expectedCategory = (got: string, expected: string, lang?: Lang) => {
  const whole = `${englishOf(got)} → expected ${englishOf(expected)}`;
  if (hasEntry(whole)) return tr(whole, lang); // the demo's own pairs
  return tr('NAME → expected OTHER', lang).replace('NAME', () => trStored(got, lang)).replace('OTHER', () => trStored(expected, lang));
};

// Dialog/dlg-restore's body ("This replaces all data on this phone with the backup from yesterday 14:00.").
// `when` is backupWhen(…, 'en') ("yesterday 14:00", "1 Mar 09:15").
export const restoreBody = (when: string, lang?: Lang) => tr(`This replaces all data on this phone with the backup from ${when}.`, lang);
// The same dialog for a backup file whose name carries no date (renamed by the owner): it names the file.
export const restoreBodyFile = (fileName: string, lang?: Lang) => tr(`This replaces all data on this phone with the backup file ${fileName}.`, lang);

// Sheet/ProviderPicker's API-key field label ("API key (DeepSeek)"). `provider` is the provider's
// displayName (config/providers.json, not translated); only "DeepSeek" is a literal dictionary entry —
// any other provider degrades to a partial token pass ("API key (OpenRouter)").
export const apiKeyFor = (provider: string, lang?: Lang) => tr(`API key (${provider})`, lang);

// Settings → Diagnose on real data (closeout #57). Both have a patterns.json rule
// (prototype/parts/10-extra-i18n.html), so any count and time translate. `time` is formatTime()'s "HH:MM".
export const bankRequestsToday = (used: number, cap: number, lang?: Lang) => tr(`Bank requests today: ${used} of ${cap}`, lang);
// A count in the source notation, so it takes the language's thousands mark.
const thousands = (n: number) => sourceNumber(n);
// Settings → Import (Oct 2026): the file being read, the new and known rows, an account's rows, the money in and out
// over the files, and the categorising result.
export const readingFile = (n: number, total: number, lang?: Lang) => tr(`Reading file ${n} of ${total}…`, lang);
export const importNewCounts = (newCount: number, dupCount: number, lang?: Lang) => tr(`${thousands(newCount)} new · ${thousands(dupCount)} already imported`, lang);
export const transactionCount = (n: number, lang?: Lang) => tr(n === 1 ? '1 transaction' : `${thousands(n)} transactions`, lang);
export const moneyInOut = (inCents: number, outCents: number, lang?: Lang) => tr(`In € ${sourceNumber(inCents / 100, 2)} · out € ${sourceNumber(outCents / 100, 2)}`, lang);
export const categorisedSummary = (toReview: number, fixedFound: number, lang?: Lang) => tr(`Categories assigned · ${thousands(toReview)} to review · ${thousands(fixedFound)} fixed costs found`, lang);
// AiTest's summary ("47 of 50 correct · 1,8 s average · € 0,002 per 100"); no price known → "—".
export const evalSummary = (correct: number, total: number, avgMs: number, costPer100: number | null, lang?: Lang) =>
  tr(`${correct} of ${total} correct · ${sourceNumber(avgMs / 1000, 1)} s average · ${costPer100 == null ? '—' : formatEuros(costPer100, { lang: L(lang), decimals: 3 })} per 100`, lang);
// Backup → "Back up now" toast ("Backup made, 4,2 MB"): decimal megabytes, one decimal.
export const backupMade = (bytes: number, lang?: Lang) => tr(`Backup made, ${sourceNumber(bytes / 1_000_000, 1)} MB`, lang);
// Diagnostics' AI line ("AI calls this month: 12 · 3.400 tokens"); the token count takes a thousands dot.
export const aiCallsThisMonth = (calls: number, tokens: number, lang?: Lang) => tr(`AI calls this month: ${calls} · ${thousands(tokens)} tokens`, lang);
// Deferred item 2: Diagnose's AI calls this month per task, in Settings → AI's order; the owner's-model mail tasks
// count as one "E-mail", the TypeSafe Jev mail check (llm_calls task `mailTriage`) as "E-mailcontrole". A task
// without calls is left out; no calls at all → null (no line). Jev everywhere: each classifier area has its label —
// H1 `recurringKind` "Recognise fixed costs"; the order checks (M3 `paymentMethod`, M4 `refundMatch`, H2
// `invoiceMatch`, M1 `orderMatch`) together as "Check orders"; M5 `wishMatch` "Match wishes"; M6 `senderDiscovery`
// "Find senders". H3's product pick (`receiptProduct`) counts with the item classification it continues, M8's tone
// guard with the explanations it checks, M9's routing with the chat.
// Winkels: Jev's four store checks and the owner's model's store insight count together as "Shops" (the drawer's
// existing label).
const TASK_ORDER: [string[], string][] = [[['categorise'], 'categorise'], [['receiptVision'], 'read-receipts'], [['itemKinds', 'receiptProduct'], 'classify-items'], [['explain', 'toneGuard'], 'explanations'], [['chat', 'chatRouting'], 'chat'], [['mailClassify', 'mailExtract', 'mailTask'], 'e-mail-2'], [['mailTriage'], 'mail-check'], [['storeMatch', 'payeeType', 'storeName', 'storeLabel', 'storeInsight'], 'shops'], [['recurringKind'], 'recognise-fixed-costs'], [['paymentMethod', 'refundMatch', 'invoiceMatch', 'orderMatch'], 'check-orders'], [['wishMatch'], 'match-wishes'], [['senderDiscovery'], 'find-senders'], [['listWord', 'productEquivalence'], 'shopping-list']];
export function aiCallsPerTask(byTask: Record<string, number>, lang: Lang): string | null {
  const parts = TASK_ORDER.map(([keys, id]) => [t(id, lang), keys.reduce((a, k) => a + (byTask[k] ?? 0), 0)] as const).filter(([, n]) => n > 0);
  return parts.length ? localizeText(`${t('per-task', lang)}: ${parts.map(([label, n]) => `${label} ${n}`).join(' · ')}`, lang) : null;
}
// Deferred item 4: the last sync's duration, one decimal.
export const lastSyncDuration = (ms: number, lang?: Lang) => tr(`Last sync: ${sourceNumber(Math.round(ms / 100) / 10, 1)} s`, lang);
export const syncResult = (time: string, newCount: number, dupCount: number, lang?: Lang) => tr(`${time} · ${newCount} new, ${dupCount} duplicates`, lang);

// Notifications → "Mute 24 hours" toast (closeout #59, Phase 6a Task 5): `time` is formatTime() of the instant
// muteFor24h() returns. patterns.json has the rule, so any time translates.
export const mutedUntil = (time: string, lang?: Lang) => tr(`Muted until tomorrow ${time}`, lang);
// Task 3 (ConfirmCard/SenderCard/LiabilityCard/WhatIfResult + the seven plan sheets): "Sneakers · € 80", the wish's
// stored name translated on its own.
export const wishTitle = (name: string, cents: number, lang?: Lang) => named(`NAME · ${formatCents(cents, { lang: L(lang), whole: true })}`, name, lang);
// WishDecide's meta ("Parked on 6 Sep"); dayLabel is formatDay(iso, 'en').
export const parkedOn = (dayLabel: string, lang?: Lang) => tr(`Parked on ${dayLabel}`, lang);
// WishDecide's "7 more days" toast ("7 more days, until 20 Sep").
export const moreDaysUntil = (n: number, dayLabel: string, lang?: Lang) => tr(`${n} more days, until ${dayLabel}`, lang);
// Phase 6b wishlist (§15.5): the Wish sheet's toast and WishDecide's Gekocht toast (the category name is translated
// on its own, the named() placeholder technique).
// Phase 6b payday banner (§15.2): "Salary received. Set € 250 aside for Buffer." / "Standing order on the 25th".
export const salaryReceivedSetAside = (amount: string, goal: string, lang?: Lang) => named(`Salary received. Set ${amount} aside for NAME.`, goal, lang);
export const standingOrderOn = (day: number, lang?: Lang) => tr(`Standing order on the ${ordinal(day)}`, lang);
// Phase 6b weekly review (§15.6): "Top 3: Albert Heijn € 67, …" and an upcoming row "Odido, 15 Sep" (a stored label).
export const topMerchants = (rows: { name: string; amount: string }[], lang?: Lang) => tr(`Top 3: ${rows.map((r) => `${r.name} ${r.amount}`).join(', ')}`, lang);
export const labelOnDay = (label: string, dayLabel: string, lang?: Lang) => named(`NAME, ${dayLabel}`, label, lang);
// First-run checklist (kompas-ui-spec.md §5.1): "3 steps to go" and "1 of 4".
export const stepsToGo = (n: number, lang?: Lang) => tr(n === 1 ? '1 step to go' : `${n} steps to go`, lang);
export const stepsDone = (done: number, total: number, lang?: Lang) => tr(`${done} of ${total}`, lang);
export const parkedUntil = (dayLabel: string, lang?: Lang) => tr(`Parked until ${dayLabel}`, lang);
export const boughtAs = (categoryLabel: string, lang?: Lang) => named('Bought, recorded as NAME', categoryLabel, lang);
// SenderCard's title ("Add sender? bol.com" / "... Thuisbezorgd"); the sender's name verbatim.
export const addSender = (name: string, lang?: Lang) => verbatim('Add sender? VALUE', name, lang);
// SenderCard's "Add" toast (task-6-brief.md senderAdded): any count (10-extra-i18n.html rule), one singular.
// To do (mail triage): the task's title as read from the mail (its own language), or — no subject and no
// extraction — named after the sender (displayNameFor(task.sender)) in the owner's language, the name verbatim.
export const taskTitle = (title: string, senderName: string, lang?: Lang) => (title.trim() ? title : verbatim('Mail from VALUE', senderName, lang));
export const senderAdded = (n: number, lang?: Lang) => tr(n === 1 ? 'Sender added, 1 order read' : `Sender added, ${n} orders read`, lang);
// GoalEdit's "Balance" segment ("Savings account NL•• 5678").
export const savingsAccount = (mask: string, lang?: Lang) => tr(`Savings account ${mask}`, lang);
// LiabilityCard's "Next instalment"/"Last payment" values ("€ 103,00 · 5 Oct"): amount is an already-formatted
// string (formatCents), dayLabel formatDay(iso, 'en'); the token pass translates the date.
export const amountOn = (amount: string, dayLabel: string, lang?: Lang) => tr(`${amount} · ${dayLabel}`, lang);
// Stage D2 (Plan/Insights, Task 5). dayLabel arguments are formatDay(iso, 'en'); "paid 3 Sep" has its rule
// (^paid( <day>)?$), as "expected 24 Sep" has.
export const paidOn = (dayLabel: string, lang?: Lang) => tr(`paid ${dayLabel}`, lang);

// Plan hub row values (prototype/parts/3-scan-plan.html Screen/Plan): the demo's own values are dictionary entries,
// any other value goes through the rule of its shape (prototype/parts/10-extra-i18n.html).
// Today's payday banner before a payday is set: the detected main income ("Found: € 3.300 on the 24th").
export const paydayFromSalary = (day: number, lang?: Lang) => tr(`Payday: the ${ordinal(day)}, from your salary`, lang);
export const incomeOnPayday = (amount: string, day: number, lang?: Lang) => tr(`${amount} on the ${ordinal(day)}`, lang);
export const fixedMonthlyPosts = (amount: string, n: number, lang?: Lang) => tr(`${amount} per month, ${n} ${plural(n, 'item', 'items')}`, lang);
export const setAsideMonthly = (amount: string, lang?: Lang) => tr(`${amount} per month set aside`, lang);
// Task 8 (PlanWhatIf toggles): "€ 29 per month" / "€ 12 per month" (GYM_CENTS/NETFLIX_CENTS).
export const perMonth = (amount: string, lang?: Lang) => tr(`${amount} per month`, lang);
export const bufferPct = (pct: number, lang?: Lang) => tr(`Buffer ${pct} %`, lang);
export const parkedAmount = (amount: string, lang?: Lang) => tr(`${amount} parked`, lang);
// kindId is the string id of the contract kind's label (labelIdOf(kind), e.g. 'energy'): "Energy ends 1 Mar".
export const contractEndingShort = (kindId: string, dayLabel: string, lang?: Lang) =>
  isolateAmounts(tr(`NAME ends ${dayLabel}`, lang).replace('NAME', () => t(kindId, lang)), lang ?? useSession.getState().lang);
// The Contracts screen's own chip has no kind prefix (the row's own name already carries it) — Screen/
// PlanContracts' "ends 1 Mar" (prototype/parts/4b-extra-screens.html), vs the Plan hub's fuller
// "Energy ends 1 Mar" (contractEndingShort above). task-5-fix1.md ruling R3.
export const endsOn = (dayLabel: string, lang?: Lang) => tr(`ends ${dayLabel}`, lang);
// Contracts/liabilities per-row second line, built from the row's own English suffix (fixture notes:
// "30 days notice" / "switch 12 Nov – 31 Dec" / "cancel monthly" / "ends 1 Jun" —
// each a literal prototype string with no shared formula across all five, task-5-fix1.md ruling R4). The note is a
// stored value (a demo database from before English first holds it in Dutch), so it goes in as its English.
export const perMonthNote = (amount: string, note: string, lang?: Lang) => tr(`${amount} per month · ${englishOf(note)}`, lang);
// Phase 6a Task 10 (F24): a real contract's second line, composed from its own dates (the five shapes above).
// The amount prefix is left off when no fixed cost is linked. Day labels are formatDay(iso, 'en').
const contractLine = (amount: string | null, note: string, lang?: Lang) => tr(amount ? `${amount} per month · ${note}` : note, lang);
export const contractNotice = (amount: string | null, days: number, lang?: Lang) => contractLine(amount, `${days} days notice`, lang);
export const contractSwitch = (amount: string | null, from: string, to: string, lang?: Lang) => contractLine(amount, `switch ${from} – ${to}`, lang);
export const contractEndsNotice = (amount: string | null, day: string, days: number, lang?: Lang) => contractLine(amount, days > 0 ? `ends ${day}, ${days} days notice` : `ends ${day}`, lang);
export const contractEnded = (amount: string | null, day: string, lang?: Lang) => contractLine(amount, `ended ${day}`, lang);
export const endingSummary = (n: number, soon: number, lang?: Lang) => tr(`${n} with an end date · ${soon} notice ${plural(soon, 'deadline', 'deadlines')} soon`, lang);
export const perMonthNoticeBy = (amount: string | null, day: string, lang?: Lang) => contractLine(amount, `Notice by ${day}`, lang);
export const contractMonthly = (amount: string | null, lang?: Lang) => contractLine(amount, 'cancel monthly', lang);
// Sheet/ContractEdit's info line (5b-extra-sheets.html): the two reminders of contractAlertDates.
export const contractReminderLine = (deadlineDay: string, lang?: Lang) => tr(`Alert 14 days before the notice deadline (${deadlineDay}) and on the day itself.`, lang);

// PlanIncome's primary-source subtitle ("monthly, 24th", prototype/parts/4b-extra-screens.html).
export const monthlyOnDay = (day: number, lang?: Lang) => tr(`monthly, ${ordinal(day)}`, lang);
// PlanFixedDetail's "Housing association · monthly, 24th" (prototype/parts/4b-extra-screens.html): the provider is a
// stored value, translated on its own.
export const commitmentMonthlyOnDay = (provider: string, day: number, lang?: Lang) => named(`NAME · monthly, ${ordinal(day)}`, provider, lang);

// PlanBudgets/PlanProposal narration and PlanIncome/PlanLiabilities/PlanContracts meta lines (Task 5 hooks): the
// demo's own values are dictionary entries, any other value goes through the rule of its shape.
export const perPeriodRange = (amount: string, startLabel: string, endLabel: string, lang?: Lang) =>
  tr(`${amount} per period · ${startLabel} – ${endLabel}`, lang);
export const perMonthOnTrack = (amount: string, lang?: Lang) => tr(`${amount} per month · on track`, lang);
export const outstandingAtProvider = (amount: string, n: number, nextDayLabel: string, lang?: Lang) =>
  tr(`${amount} at ${n} ${plural(n, 'provider', 'providers')} · next instalment ${nextDayLabel}`, lang);
export const contractsSummary = (n: number, endingSoon: number, lang?: Lang) =>
  tr(`${n} ${plural(n, 'contract', 'contracts')} · ${endingSoon} ends soon`, lang);
export const incomeMonthlyOnDay = (amount: string, day: number, lang?: Lang) => tr(`${amount} per month · payday the ${ordinal(day)}`, lang);
// PlanIncome's per-source subtitle for a yearly source ("yearly, May"). monthLabel is the English month name (MONTH_NAMES in src/lib/dates.ts).
export const yearlyInMonth = (monthLabel: string, lang?: Lang) => tr(`yearly, ${monthLabel}`, lang);

// PlanGoals' Buffer kv ("€ 960" + "of € 3.000 · 32 %", two separate DOM nodes — task-5-fix1.md minors)
// and a parked goal's "after buffer" sub-label (shown while its own monthly contribution is 0, waiting for
// the buffer to fill first).
export const ofTargetPct = (targetAmount: string, pct: number, lang?: Lang) => tr(`of ${targetAmount} · ${pct} %`, lang);
export const afterBufferNote = (amount: string, lang?: Lang) => tr(`${amount} · after buffer`, lang);

// PlanProvisions' real (non-demo) cost-row text — the demo's own 3 rows use a literal dictionary id per
// row (src/data/demo/provisions.ts) instead, since no formula reproduces those three exactly (task-5-
// fix1.md ruling R4). A real provision translates fully for any month/amount: the prototype has an
// anchored rule for each shape (9-i18n.html / 8-ar.html, "per year" and "/mo") and a dictionary entry
// for every full month name (10-extra-i18n.html). monthLabel is the English month name.
export const provisionAnnual = (monthLabel: string, amount: string, lang?: Lang) => tr(`${monthLabel} · ${amount} per year`, lang);
export const perMonthSetAside = (amount: string, lang?: Lang) => tr(`${amount} /mo`, lang);

// PlanFixed's own summary line ("€ 1.830 per month · paid € 680 this period, € 1.150 to go") — the
// demo's own literal has a dictionary id (task-5-fix1.md), real (non-demo) totals compose through here
// instead (task-5-fix2.md ruling W4) and translate through their own anchored prototype rule.
export const fixedSummary = (total: string, paid: string, remaining: string, lang?: Lang) =>
  tr(`${total} per month · paid ${paid} this period, ${remaining} to go`, lang);

// PlanHub/PlanBudgets' own "€ 1.120 per period" — same demo-literal-vs-real split as fixedSummary.
export const perPeriod = (amount: string, lang?: Lang) => tr(`${amount} per period`, lang);
// PlanFixedDetail's "No longer active" dialog title and toast for any commitment (label is its stored label).
export const noLongerActiveQuestion = (label: string, lang?: Lang) => named('NAME no longer active?', label, lang);
export const setInactive = (label: string, lang?: Lang) => named('NAME set to inactive', label, lang);
// Stage D2 Task 10 (Insights overview/category/leaks/health) and Task 11 (groceries tree, subcategory,
// product, movers, compare) share this one: CycleSelector's "24 aug – 23 sep" (4-insights-settings.html:5)
// is the same "start – end" shape Task 11's groceries/subcategory/compare headers use. startLabel/
// endLabel are formatDay(iso, 'en'); the token pass (src/i18n/engine.ts) translates each date.
// InsightsCategory's reference chip ("Nibud € 420", prototype/parts/7-js.html:174). The amount isolate no
// longer takes the space before an unsigned amount (review I1), so in Arabic this is "Nibud ⁦€ 420⁩" and
// reads "€ 420 Nibud" — the root-cause fix for triage #13's "€ 420Nibud".
export const nibudReference = (amount: string, lang?: Lang) => tr(`Nibud ${amount}`, lang);
// Accounts sheet's savings-account sub line ("NL•• •••• 5678 · savings goal Buffer", 5b-extra-sheets.html):
// goalLabel is the goal's stored label, translated on its own.
export const savingsGoalSub = (ibanMasked: string, goalLabel: string, lang?: Lang) => named(`${ibanMasked} · savings goal NAME`, goalLabel, lang);
export const cycleRange = (startLabel: string, endLabel: string, lang?: Lang) => tr(`${startLabel} – ${endLabel}`, lang);
export const rangeVsPrevious = (startLabel: string, endLabel: string, lang?: Lang) => tr(`${startLabel} – ${endLabel} against the previous period`, lang);

// InsightsGroceries' headline chip ("of € 480 · on track"): amount is an already-formatted string (formatCents), with
// RULER_STATUS_WORD's status words (PaceRuler's own accessibility label, rulerLabel above); a rule per status.
export const ofLimitOnTrack = (amount: string, status: 'fine' | 'tight' | 'over', lang?: Lang) => tr(`of ${amount} · ${RULER_STATUS_WORD.en[status]}`, lang);

// InsightsGroceries' CoverageBar note ("€ 69 without receipt · scan or link receipts to see everything").
export const withoutReceiptNote = (amount: string, lang?: Lang) => tr(`${amount} without receipt · scan or link receipts to see everything`, lang);

// InsightsGroceries' BasketCompare row ("coverage 83 %").
export const coverage = (pct: number, lang?: Lang) => tr(`coverage ${pct} %`, lang);
// Deferred item 6: "Compare basket"'s intro with the real number of staples (the prototype's 30 in the demo).
export const basketIntro = (n: number, lang?: Lang) => tr(n === 1 ? 'Your 1 staple grocery at the latest price per store.' : `Your ${n} staple groceries at the latest price per store.`, lang);

// InsightsSubcategory's headline meta ("13 % of groceries · 9 visits"); parentLabel is the lower-case English
// parent ("groceries", the one parent the groceries tree has), a rule for any share and count.
export const shareOfParentVisits = (pct: number, parentLabel: string, visits: number, lang?: Lang) =>
  tr(`${pct} % of ${parentLabel} · ${visits} ${plural(visits, 'visit', 'visits')}`, lang);
// InsightsSubcategory's delta chip ("+ € 6,10 vs last period"): deltaText is the row's own delta ("+ € 6,10",
// "± 0", "− € 4,20"), same source as GroceriesRow.delta.
export const vsPreviousPeriod = (deltaText: string, lang?: Lang) => tr(`${deltaText} vs last period`, lang);
// InsightsSubcategory's median chip ("median 6 periods € 37"): amount is an already-formatted string.
export const median6Periods = (amount: string, lang?: Lang) => tr(`median 6 periods ${amount}`, lang);

// InsightsSubcategory's product rows ("6× bought"): a rule for any count.
export const boughtTimes = (n: number, lang?: Lang) => tr(`${n}× bought`, lang);

// InsightsCategory's kv meta ("this period, day 21 of 31", 4-insights-settings.html).
export const thisPeriodDays = (elapsed: number, total: number, lang?: Lang) => tr(`this period, day ${elapsed} of ${total}`, lang);
// Insights overview's OnlineShare pct line ("33 % of variable", 4-insights-settings.html).
export const pctOfVariable = (pct: number, lang?: Lang) => tr(`${pct} % of variable`, lang);

// Settings on real data (closeout B). Every one has a patterns.json rule (prototype/parts/9-i18n.html and
// 8-ar.html), so any count, time or day translates; 1 is a dictionary entry.
export const connectionsCount = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'connection', 'connections')}`, lang);
export const camtAccounts = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'account', 'accounts')} · no connection`, lang);
export const photoReceipts = (n: number, lang?: Lang) => tr(`scan with the camera · ${n} ${plural(n, 'receipt', 'receipts')} this period`, lang);
export const receiptSourcesState = (states: { label: string; on: boolean }[], lang: Lang = useSession.getState().lang) =>
  states.map((s) => `${s.label} ${s.on ? '✓' : '–'}`).join(lang === 'ar' ? '، ' : ', ');
// Language names are shown in their own script, as on the Language screen's Segmented control.
const LANG_NAME: Record<Lang, string> = { en: 'English', nl: 'Nederlands', ar: 'العربية' };
// The rule (^(English|Nederlands|العربية), light$) is run with "Nederlands" — not an English dictionary value, so the
// token pass leaves it — and the shown language's own name is put in its place ("English" would read "Engels").
export const languageTheme = (shown: Lang, mode: 'light' | 'dark' | 'system', lang?: Lang) => tr(`Nederlands, ${mode}`, lang).replace('Nederlands', () => LANG_NAME[shown]);
export const quietHoursValue = (from: string, to: string, lang?: Lang) => tr(`quiet ${from}–${to}`, lang);
// day is relativeDay(iso, now, 'en') ("today", "yesterday", "12 Sep"); time is formatTime()'s "HH:MM".
export const lastBackup = (day: string, time: string, lang?: Lang) => tr(`last: ${day} ${time}`, lang);
// Backup's history row and restore source ("yesterday 14:00", "1 Mar 09:15"); with 'en' it is the English
// source restoreBody() takes.
export const backupWhen = (day: string, time: string, lang?: Lang) => tr(`${day} ${time}`, lang);
// Settings → Banks' summary line ("2 connections · 3 accounts"): each half has its own rule.
export const connectionsSummary = (connections: number, accounts: number, lang?: Lang) =>
  `${connectionsCount(connections, lang)} · ${accountsCount(accounts, undefined, lang)}`;
// InsightsLeaks' intro over the real leak total (prototype rule after `quiet`, 9-i18n.html / 8-ar.html).
export const leaksIntro = (amount: string, lang?: Lang) => tr(`Small, frequently recurring expenses. ${amount} together this period.`, lang);
// Why a row is a leak (the Leaks screen and the Insights preview): a shop with its visits and usual amount, or the receipt kinds.
export const leakMeta = (visits: number, medianCents: number, lang?: Lang) =>
  tr(`${visits} visits · usually ${formatCents(medianCents, { lang: L(lang) })}`, lang);
export const leakKindsMeta = (receipts: number, lang?: Lang) => tr(`Snacks and drinks from ${receipts} receipts`, lang);
// The rule line under the Leaks intro; its numbers are the engine's own.
export const leaksRule = (visits: number, usualCents: number, lang?: Lang) =>
  tr(`Small, frequent spending at one shop (${visits}+ visits this period, usually ${formatCents(usualCents, { lang: L(lang), whole: true })} or less each), plus snacks, drinks, alcohol and ready meals from your receipts.`, lang);
// InsightsCategory's chart legend over the real median and Nibud reference.
export const medianLegend = (median: string, reference: string, lang?: Lang) => tr(`Solid line: your median ${median} · dashed: Nibud ${reference}`, lang);

// Plan → Budgets' Nibud line ("Nibud: single, € 2.000–2.750", §5.11). The band is its own dictionary entry
// ("up to € 2.000", "more than € 3.500"), so it is translated apart and put in the rule's place.
const HOUSEHOLD = { single: 'single', couple: 'couple', 'family-2': 'family' } as const;
export const INCOME_BAND = { 'tot-2000': 'up to € 2.000', '2000-2750': '€ 2.000–2.750', '2750-3500': '€ 2.750–3.500', 'meer-3500': 'more than € 3.500' } as const;
export const nibudProfileLine = (household: keyof typeof HOUSEHOLD, band: keyof typeof INCOME_BAND, lang?: Lang) =>
  tr(`Nibud: ${HOUSEHOLD[household]}, BAND`, lang).replace('BAND', tr(INCOME_BAND[band], lang));
// Sheet/BudgetEdit's meta ("Nibud € 420 · your median € 540"); "—" where either is unknown.
export const nibudAndMedian = (nibud: string, median: string, lang?: Lang) => tr(`Nibud ${nibud} · your median ${median}`, lang);
// The mid-cycle leak alert (§5.22, phone spec §12.2 leak_summary): the prototype inbox's own two lines. The leak's
// name (a stored value) is translated apart and put in the rule's place.
export const leakAlertTitle = (name: string, amount: string, lang?: Lang) => named(`NAME: ${amount} this period`, name, lang);
export const leakAlertBody = (count: number, median: string, lang?: Lang) => tr(`${count} times, median ${median}. Biggest leak.`, lang);

// ---- Phase 6a: alert and notification copy (kompas-ui-spec.md §10, §5.48; phone spec §12.3 tone rules) ----------
// Names the owner or a bank chose (a fixed cost, a merchant, a category label) are translated apart and put in
// the rule's place (NAME, see named()), so a stored Dutch category label reads in the app's language too.
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export const weekdayOf = (iso: string, lang?: Lang) => tr(WEEKDAY[new Date(`${iso}T12:00:00Z`).getUTCDay()], lang);
export const allowanceToday = (euros: string, lang?: Lang) => tr(`${euros} today`, lang);
export const daysToPayday = (days: number, fixedCovered: boolean, lang?: Lang) =>
  tr(fixedCovered ? `${days} days to payday. Fixed costs are covered.` : `${days} days to payday.`, lang);
export const commitmentOn = (label: string, amount: string, weekday: string, lang?: Lang) => named(`NAME ${amount} on ${weekday}`, label, lang);
export const balanceAfterFixed = (amount: string, lang?: Lang) => tr(`Balance after other fixed costs: ${amount}.`, lang);
export const commitmentAtRisk = (label: string, lang?: Lang) => named('NAME is at risk', label, lang);
export const shortOn = (weekday: string, amount: string, lang?: Lang) => tr(`On ${weekday} you are ${amount} short. Open Kompas for options.`, lang);
export const setAsideFor = (amount: string, goal: string, lang?: Lang) => named(`Set aside ${amount} for NAME.`, goal, lang);
export const savingsExpectedAfter = (amount: string, goal: string, day: string, lang?: Lang) => named(`${amount} to NAME expected after ${day}.`, goal, lang);
export const incomeExpectedOn = (amount: string, day: number, lang?: Lang) => tr(`${amount} expected on the ${ordinal(day)}.`, lang);
export const aheadOfPace = (label: string, lang?: Lang) => named('NAME is ahead of pace', label, lang);
export const overBudget = (label: string, lang?: Lang) => named('NAME over budget', label, lang);
export const spentOf = (spent: string, limit: string, lang?: Lang) => tr(`${spent} of ${limit} spent.`, lang);
export const addedToPlan = (label: string, amount: string, lang?: Lang) => named(`Added to your plan: NAME ${amount} per month`, label, lang);
export const seenTimesLast = (times: number, day: string, lang?: Lang) => tr(`Seen ${times}×, last ${day}.`, lang);
export const notSeen = (label: string, amount: string, lang?: Lang) => named(`NAME ${amount} not seen`, label, lang);
export const expectedOnDay = (day: string, lang?: Lang) => tr(`Expected on ${day}.`, lang);
export const amountAt = (label: string, amount: string, lang?: Lang) => named(`NAME ${amount}`, label, lang);
export const twiceYourMedian = (median: string, lang?: Lang) => tr(`More than twice your median here (${median}).`, lang);
export const largeExpense = (label: string, amount: string, lang?: Lang) => named(`Large expense: NAME ${amount}`, label, lang);
export const wishDecideNow = (label: string, amount: string, lang?: Lang) => named(`NAME ${amount} — decide now`, label, lang);
export const fitsDailyBudget = (euros: string, fits: boolean, lang?: Lang) => tr(fits ? `Fits your daily budget now (${euros}).` : `Does not fit your daily budget now (${euros}).`, lang);
export const reviewTodo = (minutes: number, todo: number, lang?: Lang) => tr(`${minutes} minutes. ${todo} transactions to categorise.`, lang);
// A fixed cost's type (an internal key) names it by the kind's own string id; a contract of another kind by its label.
const CONTRACT_KIND_ID: Record<string, string> = { energy: 'energy-contract', health_insurance: 'health-insurance', phone: 'phone-plan', internet: 'internet-plan', insurance: 'insurance-2', energie: 'energy-contract', zorg: 'health-insurance', telefoon: 'phone-plan', verzekering: 'insurance-2' }; // the Dutch keys stay for alerts already stored
export const contractEndsOn = (kind: string, label: string, day: string, lang?: Lang) => {
  const id = CONTRACT_KIND_ID[kind];
  return id ? isolateAmounts(tr(`NAME ends on ${day}`, lang).replace('NAME', () => t(id, lang)), lang ?? useSession.getState().lang) : named(`NAME ends on ${day}`, label, lang);
};
export const noticeUntilCompare = (day: string, lang?: Lang) => tr(`Notice period until ${day}. Compare providers.`, lang);
export const liabilityOn = (label: string, amount: string, day: string, lang?: Lang) => named(`NAME ${amount} on ${day}`, label, lang);
export const balanceShortForInstalment = (lang?: Lang) => tr('Your balance after fixed costs does not cover this instalment.', lang);
export const upcomingNotCovered = (label: string, days: number, lang?: Lang) => named(`NAME in ${days} days, not covered`, label, lang);
export const amountExpected = (amount: string, lang?: Lang) => tr(`${amount} expected.`, lang);
export const bankExpiresIn = (days: number, lang?: Lang) => tr(`Bank connection expires in ${days} days`, lang);
export const receiptToCheck = (merchant: string, lang?: Lang) => named('Receipt from NAME to check', merchant, lang);
export const sourceFailing = (source: string, lang?: Lang) => named('NAME is not fetching receipts', source, lang);
export const cycleClosed = (from: string, to: string, lang?: Lang) => tr(`Period ${from} – ${to} closed`, lang);
export const cycleTotals = (income: string, spent: string, saved: string, lang?: Lang) => tr(`Income ${income}, spent ${spent}, saved ${saved}.`, lang);
export const notUpdatedDays = (days: number, lang?: Lang) => tr(`Kompas has not updated for ${days} days`, lang);


// Phase 6c inbox rows (4-insights-settings.html "Earlier"): any shop and amount through the anchored rules in
// 9-i18n.html/8-ar.html; amounts already formatted (formatCents).
export const purchaseNotSeen = (merchant: string, amount: string, lang?: Lang) => tr(`${merchant} ${amount} not seen on your bank account`, lang);
export const amountChanged = (label: string, from: string, to: string, lang?: Lang) => named(`NAME: ${from} → ${to}`, label, lang);
export const refundedAmount = (merchant: string, amount: string, lang?: Lang) => tr(`${merchant}: ${amount} refunded`, lang);
// To do alerts (spec §4.5, 4-insights-settings.html hidden inbox rows): the task's title and the sender's name
// go in verbatim (see `verbatim`); the time (formatTime) is in the language's digits and the Arabic rule isolates it. `day` is an English
// "Tuesday 13 Oct".
export const appointmentTomorrow = (title: string, time: string, lang: Lang) => verbatim(`Appointment tomorrow: VALUE at ${time}`, title, lang);
export const appointmentOn = (day: string, title: string, time: string, lang: Lang) => verbatim(`Appointment on ${day}: VALUE at ${time}`, title, lang);
// An appointment known by its day only (review B5): the same sentences without a time.
export const appointmentTomorrowDay = (title: string, lang: Lang) => verbatim('Appointment tomorrow: VALUE', title, lang);
export const appointmentOnDay = (day: string, title: string, lang: Lang) => verbatim(`Appointment on ${day}: VALUE`, title, lang);
export const todoToday = (title: string, lang: Lang) => verbatim('To do today: VALUE', title, lang);
export const fromMailOf = (sender: string, lang: Lang) => verbatim('In an e-mail from VALUE.', sender, lang);
// To do screen and task sheet (spec §5, 4b-extra-screens.html Screen/Todo, 5b-extra-sheets.html Sheet/Task).
// `day` is "today", "tomorrow" or an English "17 Sep"; the time (or "10:30 – 11:00", formatTime) is in the language's digits and sits in
// an LTR isolate in Arabic. The meta line joins the sender's name, the day and the place; names and places are
// shown as read from the mail and never go through tr().
const ltrIsolate = (s: string, lang: Lang) => (lang === 'ar' ? `\u2066${s}\u2069` : s);
export const taskWhen = (day: string, time: string, lang: Lang) => `${tr(day, lang)} ${ltrIsolate(localizeText(time, lang), lang)}`;
export const taskDue = (day: string, lang: Lang) => tr(`by ${day}`, lang);
/** An appointment known by its day only (review B5): "on 14 Oct", or just "today" / "tomorrow". */
export const taskOn = (day: string, lang: Lang) => tr(day === 'today' || day === 'tomorrow' ? day : `on ${day}`, lang);
/** The sheet's "When" of such an appointment: the day alone ("14 Oct", "tomorrow"). */
export const taskDay = (day: string, lang: Lang) => tr(day, lang);
export const taskMeta = (parts: (string | null | undefined)[]) => parts.filter((p): p is string => !!p).join(' · ');
export const tasksDone = (n: number, lang?: Lang) => tr(`Done (${n})`, lang);
// Task 8b: the Inbox's pay-later question names the payee as the bank wrote it (verbatim, never translated).
export const isPayLater = (payee: string, lang: Lang) => verbatim('Is VALUE a pay-later provider?', payee, lang);
// Jev everywhere: the Inbox's questions for an answer in the ask band (4-insights-settings.html hidden rows). Amounts go
// in formatted for the language; a fixed cost's label (a stored value) through NAME.
export const invoiceBelongsTo = (amount: string, label: string, lang?: Lang) => named(`Does this invoice of ${amount} belong to NAME?`, label, lang);
// Two proper names verbatim: the sentence is translated around VALUE and SECOND, and both go in in one pass (so a name
// that reads "SECOND" is never replaced).
const verbatimPair = (sentence: string, first: string, second: string, lang: Lang = useSession.getState().lang) =>
  isolateAmounts(tr(sentence, lang).replace(/VALUE|SECOND/g, (m) => (m === 'VALUE' ? first : second)), lang);
// M3–M5: the shop, the payee and the wish as written; `day` is an English day label (formatDay(iso, 'en')).
export const howDidYouPay = (shop: string, amount: string, lang?: Lang) => verbatim(`How did you pay at VALUE (${amount})?`, shop, lang);
export const refundBelongsTo = (amount: string, shop: string, day: string, lang?: Lang) => verbatim(`Does this refund of ${amount} belong to VALUE on ${day}?`, shop, lang);
export const paymentIsYourWish = (payee: string, wish: string, lang?: Lang) => verbatimPair('Is this payment to VALUE your SECOND?', payee, wish, lang);
// Settings → AI's classifier section ("Fast sorting (TypeSafe Jev)"): the classifier's name (config/classifier.json
// `displayName`) is a proper name and goes in verbatim, so another provider needs no new string.
export const fastSorting = (classifierName: string, lang?: Lang) => verbatim('Fast sorting (VALUE)', classifierName, lang);
/** `day` is an English day label ("2 Sep"); the token pass translates the month. */
export const settledAgainst = (day: string, lang?: Lang) => tr(`Offset against the purchase of ${day}.`, lang);

// Phase 7: the store login screen's header ("Sign in at Jumbo; you'll return here automatically.") for any store.
export const loginAt = (store: string, lang?: Lang) => named("Sign in at NAME; you'll return here automatically.", store, lang);

// Phase 7 Settings → Receipts: a store's last sync ("13:58" today, else "5 Sep"; "—" before the first) and its
// receipts this period; mail's orders this period; the toast after a store login.
export const lastSyncReceipts = (when: string, n: number, lang?: Lang) => tr(`last sync ${when} · ${n} ${plural(n, 'receipt', 'receipts')}`, lang);
export const mailOrders = (n: number, lang?: Lang) => tr(`orders from approved senders · ${n} this period`, lang);
// Settings hub's E-mail row ("Gmail · 12 senders"): the connected mailboxes' brand names, then the active senders.
export const mailboxSummary = (providers: string[], senders: number, lang?: Lang) => `${providers.join(', ')} · ${tr(`${senders} ${plural(senders, 'sender', 'senders')}`, lang)}`;
export const storeConnected = (store: string, lang?: Lang) => named('NAME connected', store, lang);

// Sheet/PurchaseAssign's meta ("Klarna payment of € 103,00 seen on 5 Aug. Which purchase is it for?"): any
// provider, amount (formatted) and English day label.
export const paymentSeenFor = (provider: string, amount: string, day: string, lang?: Lang) => tr(`${provider} payment of ${amount} seen on ${day}. Which purchase is it for?`, lang);

// Winkels (stores spec §3.1): a store row's meta, "48 purchases · last 12 Sep" (all the purchases and the
// last one's English day label, formatDay(iso, 'en')).
export const storeMeta = (n: number, lastDay: string, lang?: Lang) => tr(`${n} ${plural(n, 'purchase', 'purchases')} · last ${lastDay}`, lang);
// A shop row's third line (7b-extra-js.html storeRow): what was spent there this period.
export const thisPeriod = (amount: string, lang?: Lang) => tr(`${amount} this period`, lang);
// A shop's name as the data has it, in its own direction: in Arabic a first-strong isolate keeps a Latin name
// ("bol.com", "AH to go") from being reordered by the right-to-left text around it, and keeps its digits as written.
export const storeName = (name: string, lang: Lang) => (lang === 'ar' ? `⁨${name}⁩` : name);
// Winkels (stores spec §3.2): one store. Amounts go in formatted for the language (tr reads them back); a day is an
// English day label (formatDay(iso, 'en')); a name from the data sits in a first-strong isolate so no pass touches it.
const kept = (name: string) => `⁨${name}⁩`;
export const storeYearMeta = (yearAmount: string, avgAmount: string, lang?: Lang) => tr(`12 months ${yearAmount} · avg ${avgAmount} per purchase`, lang);
export const storeNameSeen = (firstDay: string, n: number, lastDay: string, lang?: Lang) => tr(`since ${firstDay} · ${n}× · last ${lastDay}`, lang);
export const aiPercent = (pct: number, lang?: Lang) => tr(`AI ${pct} %`, lang);
export const sameShop = (other: string, store: string, lang?: Lang) => tr(`Is '${kept(other)}' the same shop as ${kept(store)}?`, lang);
export const allNames = (n: number, lang?: Lang) => tr(`All names (${n})`, lang);
export const nextInstalment = (day: string, lang?: Lang) => tr(`next instalment ${day}`, lang);
export const lineItems = (n: number, lang?: Lang) => tr(n === 1 ? '1 item' : `${n} items`, lang);
// Sheet/StoreMerge's question, "Merge Jumbo with Albert Heijn?" (both names as the data has them).
export const mergeAsk = (from: string, into: string, lang?: Lang) => tr(`Merge ${kept(from)} with ${kept(into)}?`, lang);

// Sharing (Oct 2026). Names come from the household's data, so each sits in a first-strong isolate (`kept`) like a store's.
export const memberCount = (n: number, lang?: Lang) => tr(n === 1 ? '1 member' : `${n} members`, lang);
export const membersLine = (n: number, lang?: Lang) => tr(n === 1 ? '1 member · end-to-end encrypted' : `${n} members · end-to-end encrypted`, lang);
export const changesCount = (n: number, lang?: Lang) => tr(n === 1 ? '1 change' : `${n} changes`, lang);
export const syncedChanges = (n: number, lang?: Lang) => tr(n === 1 ? 'Synced 1 change' : `Synced ${n} changes`, lang);
export const changesWaiting = (n: number, name: string, lang?: Lang) => tr(n === 1 ? `1 change is waiting for ${kept(name)}.` : `${n} changes are waiting for ${kept(name)}.`, lang);
export const changesFor = (n: number, name: string, lang?: Lang) => tr(n === 1 ? `1 change for ${kept(name)}` : `${n} changes for ${kept(name)}`, lang);
export const youLeft = (household: string, lang?: Lang) => tr(`You left ${kept(household)}`, lang);
export const memberRemoved = (name: string, lang?: Lang) => tr(`${kept(name)} removed`, lang);
export const memberJoined = (name: string, household: string, lang?: Lang) => tr(`${kept(name)} joined ${kept(household)}`, lang);
export const stopSharingAsk = (cost: string, lang?: Lang) => tr(`Stop sharing ${kept(cost)}?`, lang);
// Shared costs (Screen/SharingSplit): the other member's name goes through kept(), a day label is English source.
export const paidBy = (name: string, lang?: Lang) => tr(`Paid by ${kept(name)}`, lang);
export const transferTo = (name: string, lang?: Lang) => tr(`Transfer to ${kept(name)}`, lang);
export const transferFrom = (name: string, lang?: Lang) => tr(`Transfer from ${kept(name)}`, lang);
export const sinceShared = (day: string, n: number, lang?: Lang) => tr(n === 1 ? `since ${day} · 1 shared purchase` : `since ${day} · ${n} shared purchases`, lang);
export const splitFixedNote = (names: string, lang?: Lang) => tr(`The split is fixed when you save. What ${kept(names)} owes you appears under Shared costs.`, lang);
export const moreThanOwed = (name: string, lang?: Lang) => tr(`More than ${kept(name)} owes you`, lang);
export const creditCameIn = (amount: string, day: string, lang?: Lang) => tr(`${amount} came in on ${day}`, lang);
export const markTransferSettled = (name: string, lang?: Lang) => tr(`Mark the transfer from ${kept(name)} as settled?`, lang);
// Whole sentences with the member's name inside (word order differs per language): "Sara owes you", "You owe Sara", "Ask Sara to mark it settled."
export const owesYou = (name: string, lang?: Lang) => tr(`${kept(name)} owes you`, lang);
export const youOwe = (name: string, lang?: Lang) => tr(`You owe ${kept(name)}`, lang);
export const askToMarkSettled = (name: string, lang?: Lang) => tr(`Ask ${kept(name)} to mark it settled.`, lang);
export const removeMemberAsk = (name: string, lang?: Lang) => tr(`Remove ${kept(name)}?`, lang);
// `when` is an English fragment ("just now", "2 min ago", "3 h ago", "12 Sep"; src/hooks/useSharing.ts `seenWhen`), null: never seen.
export const lastSeenText = (when: string | null, lang?: Lang) => tr(when ? `last seen ${when}` : 'not seen yet', lang);
// `day` is "today", "yesterday" or formatDay(iso, 'en'); `time` is formatTime(iso, 'en'); null day: no file yet.
export const lastFileText = (day: string | null, time: string, lang?: Lang) => tr(day ? `last file ${day} ${time}` : 'no file yet', lang);
export const listsCount = (n: number, lang?: Lang) => tr(n === 1 ? '1 list' : `${n} lists`, lang);
export const wishesCount = (n: number, lang?: Lang) => tr(n === 1 ? '1 wish' : `${n} wishes`, lang);
// One switch's second line ("lists, items and ticks · 3 lists"): the words, then the count when the type has one.
export const kindSub = (base: string, count: string | null, lang?: Lang) => (count ? `${tr(base, lang)} · ${count}` : tr(base, lang));
// `neutral`: a real member's gender is not known, so only the demo's Sara is "her".
export const privateKeeps = (others: string[], lang?: Lang, neutral = false) => tr(others.length === 1 ? `Private keeps further changes on this phone. What ${kept(others[0])} already has stays on ${neutral ? 'their phone until they delete it' : 'her phone until she deletes it'}.` : 'Private keeps further changes on this phone. What the household already has stays on their phones until they delete it.', lang);
// A shared list's footnote: one other member is named; with more (or none left) it is "The household".
export const privateListNote = (others: string[], lang?: Lang) => tr(others.length === 1 ? `Private items stay on this phone. ${kept(others[0])} sees everything else on this list.` : 'Private items stay on this phone. The household sees everything else on this list.', lang);
export const sharedWithNames = (names: string[], lang?: Lang) => names.map(kept).join(lang === 'ar' ? '، ' : ', ');
export const changesFrom = (name: string, lang?: Lang) => tr(`Changes from ${kept(name)}`, lang);
export const askToSend = (name: string, lang?: Lang) => tr(`Ask ${kept(name)} to send it again`, lang);
export const lastFileFailed = (name: string, lang?: Lang) => tr(`${kept(name)}'s last file could not be opened.`, lang);
export const needsSignIn = (carrier: string, lang?: Lang) => tr(`${carrier} needs you to sign in again.`, lang);
// Boodschappenlijst: "3 open lists" under the title (prototype Screen/Lists; the rules are in 10-extra-i18n.html).
export const openListsCount = (n: number, lang?: Lang) => tr(`${n} open ${plural(n, 'list', 'lists')}`, lang);
// Who owes whom, one sentence each (a name and an amount inside a sentence reorder per language). `amount` is sourceCents().
export const owesYouAmount = (name: string, amount: string, lang?: Lang) => tr(`${kept(name)} owes you ${amount}`, lang);
export const youOweAmount = (name: string, amount: string, lang?: Lang) => tr(`You owe ${kept(name)} ${amount}`, lang);
// A shared cost's screen-reader label: who it is shared with (a count from three members up) and your part. `amount` is sourceCents().
export const sharedWithShare = (name: string, others: number, amount: string, lang?: Lang) =>
  tr(others > 1 ? `shared with ${others} members, your share ${amount}` : `shared with ${kept(name)}, your share ${amount}`, lang);
