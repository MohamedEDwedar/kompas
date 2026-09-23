// The only file under src/ that may contain Dutch literals. Every composed sentence
// the UI shows is a named function here, so the string audit can list them.
// Each composer builds the Dutch source and hands it to tr(); the matching rule lives in
// the prototype (prototype/parts/9-i18n.html, 10-extra-i18n.html) and is exported to
// i18n/patterns.json. Dutch plurals are decided here — a regex replacement cannot.
import { tr } from './index';
import { useSession, type Lang } from '@/state/session';
import { formatCents } from '@/lib/money';

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const toConfirm = (n: number, lang?: Lang) => tr(`${n} te bevestigen`, lang);
export const seenTimes = (n: number, lastDay: string, lang?: Lang) => tr(`gezien ${n}×, laatste ${lastDay}`, lang);

export const itemCount = (n: number, lang?: Lang) => tr(`${n} artikelen`, lang);
export const receiptCount = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'bon', 'bonnen')}`, lang);
export const receiptsToCheck = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'bon', 'bonnen')} te controleren`, lang);
export const wishesToDecide = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'wens', 'wensen')} te beslissen`, lang);
export const visits = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'bezoek', 'bezoeken')}`, lang);
export const orders = (n: number, lang?: Lang) => tr(`${n} bestellingen`, lang);
export const senders = (n: number, lang?: Lang) => tr(`${n} afzenders`, lang);
export const sendersFound = (n: number, lang?: Lang) => tr(`${n} afzenders gevonden`, lang);
export const aliases = (n: number, lang?: Lang) => tr(`${n} aliassen`, lang);
export const viewAll = (n: number, lang?: Lang) => tr(`Alle ${n} bekijken`, lang);

export const fixedCostsToConfirm = (n: number, lang?: Lang) => tr(`${n} vaste lasten te bevestigen`, lang);
export const fixedCostLabel = (label: string, lang?: Lang) => tr(`vaste last ${label}`, lang);
export const uncategorised = (n: number, lang?: Lang) => tr(`${n} transacties zonder categorie`, lang);
export const notSeenPeriods = (n: number, lang?: Lang) => tr(`${n} periodes niet gezien`, lang);

export const dayOfCycle = (day: number, total: number, lang?: Lang) => tr(`dag ${day} van ${total}`, lang);
export const stepOf = (step: number, total: number, lang?: Lang) => tr(`Stap ${step} van ${total}`, lang);
export const daysLeft = (n: number, lang?: Lang) => tr(`Nog ${n} dagen`, lang);
export const daysAgo = (n: number, lang?: Lang) => tr(`${n} dagen geleden`, lang);
export const expiresInDays = (n: number, lang?: Lang) => tr(`verloopt over ${n} dagen`, lang);
export const decideInDays = (n: number, lower = false, lang?: Lang) => tr(`${lower ? 'beslis' : 'Beslis'} over ${n} dagen`, lang);
export const daysToPaydayCovered = (n: number, lang?: Lang) => tr(`Nog ${n} dagen tot salaris. Vaste lasten zijn gedekt.`, lang);
export const perDayUntilPayday = (amount: string, days: number, lang?: Lang) => tr(`${amount} per dag, nog ${days} dagen tot salaris`, lang);
export const updatedAt = (time: string, lang?: Lang) => tr(`bijgewerkt ${time}`, lang);
// dayLabel is the Dutch day label from formatDay()/relativeDay() (src/lib/dates.ts), e.g. "24 sep" —
// tr() applies the /\bverwacht\b/g rule and tokenises the day label the same way it already does for
// seenTimes()'s lastDay argument.
export const expectedOn = (dayLabel: string, lang?: Lang) => tr(`verwacht ${dayLabel}`, lang);

// Today screen (Task 7). dayLabel arguments are the Dutch source (e.g. relativeDay(iso, now, 'nl')
// or formatDay(iso, 'nl')), not the already-translated text — tr() needs the Dutch sentence whole,
// as extracted verbatim from the prototype (e.g. "gisteren · 2 rekeningen", "salaris 24 sep"), to hit
// the exact dictionary match. None of these have a prototype pattern rule for arbitrary numbers (only
// the demo's own values are extracted), so an out-of-demo count degrades to a partly-untranslated
// token pass; see i18n.test.ts for the values this is verified against.
export const accountsCount = (n: number, dayLabel?: string, lang?: Lang) =>
  dayLabel ? tr(`${dayLabel} · ${n} ${plural(n, 'rekening', 'rekeningen')}`, lang) : tr(`${n} ${plural(n, 'rekening', 'rekeningen')}`, lang);
export const paydayOn = (dayLabel: string, lang?: Lang) => tr(`salaris ${dayLabel}`, lang);
export const belowZero = (cents: number, lang?: Lang) => tr(`Je zit ${formatCents(cents, { whole: true })} onder nul deze periode`, lang);
export const notUpdatedSince = (days: number, lang?: Lang) => tr(`niet bijgewerkt sinds ${days} ${plural(days, 'dag', 'dagen')}`, lang);
export const shortfall = (cents: number, lang?: Lang) => tr(`${formatCents(cents, { whole: true })} tekort`, lang);
// The Today "Te bevestigen" chip's plain count ("3 vaste lasten"), distinct from fixedCostsToConfirm's
// longer "... te bevestigen" phrase used elsewhere.
export const fixedCostsCount = (n: number, lang?: Lang) => tr(`${n} vaste lasten`, lang);
// label is the raw (Dutch) commitment label from data (e.g. "Huur"); dayLabel is its Dutch due-date source.
export const commitmentDue = (label: string, dayLabel: string, lang?: Lang) => tr(`${label}, ${dayLabel}`, lang);

// Tab and filter badges: "<label> · <count>". Only these labels have a rule.
export type BadgeLabel = 'Te controleren' | 'Actief' | 'Voorgesteld' | 'Geblokkeerd' | 'E-mail' | 'Vaste lasten';
export const tabBadge = (label: BadgeLabel, n: number, lang?: Lang) => tr(`${label} · ${n}`, lang);
export const confirmAllHighConfidence = (n: number, lang?: Lang) => tr(`Bevestig alles met hoge zekerheid (${n})`, lang);
export const inboxUnread = (n: number, lang?: Lang) => tr(`Inbox, ${n} ongelezen`, lang);
export const moreItems = (n: number, lang?: Lang) => tr(`… ${n} meer`, lang);
// Transactions' search-empty state (prototype/parts/7-js.html renderTx()): i18n/patterns.json has a
// real rule for an arbitrary query, so this fully translates for any search text.
export const nothingFoundFor = (q: string, lang?: Lang) => tr(`Niets gevonden voor '${q}'`, lang);

// PaceRuler's accessibility label. Ports a prototype JS-function rule that tr() cannot apply:
// i18n/patterns.json marks /^(.+), (\d+) van (\d+) euro, (.+)$/ as the "(function)" sentinel
// (prototype/parts/9-i18n.html:40, 8-ar.html:38), so src/i18n/index.ts skips it at runtime.
const RULER_STATUS_WORD: Record<Lang, Record<'fine' | 'tight' | 'over', string>> = {
  nl: { fine: 'op schema', tight: 'voor op schema', over: 'over' },
  en: { fine: 'on track', tight: 'ahead of pace', over: 'over' },
  ar: { fine: 'على المسار', tight: 'متقدّم', over: 'تجاوز' },
};
export const rulerLabel = (category: string, spentEuros: number, limitEuros: number, status: 'fine' | 'tight' | 'over', lang: Lang = useSession.getState().lang): string => {
  const cat = tr(category, lang);
  const word = RULER_STATUS_WORD[lang][status];
  if (lang === 'ar') return `${cat}، ${spentEuros} من ${limitEuros} يورو، ${word}`;
  if (lang === 'en') return `${cat}, ${spentEuros} of ${limitEuros} euro, ${word}`;
  return `${cat}, ${spentEuros} van ${limitEuros} euro, ${word}`;
};

// Check sheet verdict lines (Task 8, prototype/parts/7-js.html runCheck()). Days uses the prototype's own
// `nl.format(days).replace(',00','')` — Dutch-style comma decimals in every language (amounts/numbers never
// mirror, AGENTS.md §3), which is why the reference screenshot shows "That's 2,13 days..." in English too.
const DAYS_FMT = new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatDaysNl = (n: number) => DAYS_FMT.format(n).replace(',00', '');
// i18n/patterns.json has a real (non-"(function)") rule for this exact sentence shape in every language,
// so tr() alone would translate any days value correctly — this composer only keeps the Dutch literal out of JSX.
export const daysOfAllowance = (days: number, lang?: Lang) => tr(`Dit is ${formatDaysNl(days)} dag van je dagbudget.`, lang);
export const thenPerDay = (amount: string, lang?: Lang) => tr(`Daarna ${amount} per dag tot salaris.`, lang);
export const thenBelowZero = (amount: string, lang?: Lang) => tr(`Je zit dan ${amount} onder nul deze periode.`, lang);

// "X staat dan op Y van Z." (prototype/parts/8-ar.html:29): the pattern's Arabic side is the "(function)"
// sentinel (a per-category-gender AR_CATS lookup the extractor can't serialise), so the whole rule — EN
// included — is dropped from patterns.json at build time (src/i18n/index.ts's RULES filter). Ported by hand,
// like rulerLabel. ponytail: unlike the prototype's AR_CATS table, this doesn't gender-agree the Arabic verb
// per category (سيصبح is masculine); upgrade to a per-category table if a native reviewer flags a category.
const CATEGORY_AFTER_TEMPLATE: Record<Lang, (cat: string, after: string, limit: string) => string> = {
  nl: (c, a, l) => `${c} staat dan op ${a} van ${l}.`,
  en: (c, a, l) => `${c} would then be at ${a} of ${l}.`,
  ar: (c, a, l) => `${c} سيصبح ${a} من ${l}.`,
};
export const categoryAfter = (category: string, afterAmount: string, limitAmount: string, lang: Lang = useSession.getState().lang) =>
  CATEGORY_AFTER_TEMPLATE[lang](tr(category, lang), afterAmount, limitAmount);

// HeroExplain's "Per dag, N dagen" row. No patterns.json rule covers an arbitrary N (only the demo's own
// "Per dag, 11 dagen" has a literal dictionary id), so any other cycle length degrades to a partly-untranslated
// token pass, same tradeoff as accountsCount above.
export const perDayDays = (days: number, lang?: Lang) => tr(`Per dag, ${days} dagen`, lang);

// IncomeEdit's "Dag" field (Task 8): only the demo's own days ("11e", "24e") have a dictionary id — no
// pattern covers an arbitrary ordinal, same tradeoff as perDayDays above.
export const dayOrdinal = (day: number, lang?: Lang) => tr(`${day}e`, lang);

// Task 9 (Transactions, transaction/receipt detail, CategoryPicker, LinkReceipt). name/merchant/dayLabel
// arguments are Dutch-source values (a raw data-layer name, or a relativeDay/formatDay(iso, 'nl') result),
// same convention as Task 7/8's composers above.

// "Albert Heijn, 14 artikelen" (TransactionDetail's receipt row, LinkReceipt's rows): i18n/patterns.json
// has a real (\d+) artikelen rule for any count, so this fully translates for any name/n, not just the demo's.
export const receiptItems = (name: string, n: number, lang?: Lang) => tr(`${name}, ${n} artikelen`, lang);

// LinkReceipt's row subtitle ("23 aug · foto" / "26 aug · Lidl Plus"): both demo values are literal
// dictionary entries; any other day/source degrades to a partial token pass, same tradeoff as accountsCount.
export const receiptSource = (dayLabel: string, source: string, lang?: Lang) => tr(`${dayLabel} · ${source}`, lang);

// LinkReceipt's subtitle ("Bonnen zonder transactie, ± 3 dagen rond 24 aug"). No patterns.json rule covers
// an arbitrary day count/date, so this degrades to a partial token pass outside the demo's own 3/"24 aug".
export const receiptsNear = (days: number, dayLabel: string, lang?: Lang) => tr(`Bonnen zonder transactie, ± ${days} dagen rond ${dayLabel}`, lang);

// TransactionDetail-Commitment's switch row title ("Onderdeel van vaste last: Huur"): a literal dictionary
// entry for the demo's one commitment-linked transaction (Huur); any other label falls back to a partial
// token pass (same tradeoff as categoryAfter/perDayDays), since patterns.json has no generic rule for it.
export const partOfFixedCost = (label: string, lang?: Lang) => tr(`Onderdeel van vaste last: ${label}`, lang);

// CategoryPicker's switch row ("Ook toepassen op 14 eerdere transacties van Albert Heijn"): literal for the
// demo's own count/merchant; degrades to a partial token pass for any other pair, same tradeoff as above.
export const applyToEarlier = (n: number, merchant: string, lang?: Lang) => tr(`Ook toepassen op ${n} eerdere transacties van ${merchant}`, lang);

// CategoryPicker's save toast ("Categorie Boodschappen opgeslagen, ook toegepast op 14 eerdere transacties",
// prototype/parts/7-js.html pickCategory()). i18n/patterns.json's rule for this hardcodes "14" in its own
// regex source (prototype/parts/9-i18n.html:33) — it is not actually parametrised by count — and its
// Arabic side is the "(function)" sentinel (a per-category-gender AR_CATS lookup, prototype/parts/8-ar.html:32),
// so the whole rule is dropped from patterns.json at build time (same reason as categoryAfter). Ported by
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
  CATEGORY_SAVED_TEMPLATE[lang](tr(category, lang), n);

// ReceiptDetail's delete dialog body ("De 14 artikelen verdwijnen uit je inzichten. De transactie blijft
// staan."): literal for the demo's own count; degrades to a partial token pass for any other count.
export const itemsDisappear = (n: number, lang?: Lang) => tr(`De ${n} artikelen verdwijnen uit je inzichten. De transactie blijft staan.`, lang);

// Task 10 (Scan: receipt review, prototype/parts/3-scan-plan.html Screen/ReceiptReview). dayNl is a
// Dutch-source day label (relativeDay(iso, now, 'nl')), same convention as receiptSource/accountsCount
// above. Only the demo's own "Gekoppeld aan: Lidl € 34,18 gisteren" is a literal dictionary entry — any
// other merchant/amount/day degrades to a partial token pass.
export const linkedTo = (merchant: string, cents: number, dayNl: string, lang?: Lang) =>
  tr(`Gekoppeld aan: ${merchant} ${formatCents(cents)} ${dayNl}`, lang);

// The review screen's item-sum line. i18n/patterns.json has real (non-"(function)") rules for both
// shapes ("^Som artikelen (.+) ✓$", "^Som (.+) ≠ totaal (.+)$"), so these fully translate for any amount.
export const itemSumOk = (cents: number, lang?: Lang) => tr(`Som artikelen ${formatCents(cents)} ✓`, lang);
export const itemSumMismatch = (sumCents: number, totalCents: number, lang?: Lang) =>
  tr(`Som ${formatCents(sumCents)} ≠ totaal ${formatCents(totalCents)}`, lang);
// The mismatch line's second sentence, rendered as its own Txt node (a separate colour from the sum
// itself) — patterns.json's rule for it has no capture group, just a fixed phrase in every language.
export const tapItemToCorrect = (lang?: Lang) => tr('· tik een artikel om te corrigeren', lang);

// The confirm button's toast ("Bon opgeslagen, gekoppeld aan Lidl € 34,18"): literal for the demo's own
// merchant/amount; degrades to a partial token pass for any other pair, same tradeoff as linkedTo above.
export const receiptSavedLinked = (merchant: string, cents: number, lang?: Lang) =>
  tr(`Bon opgeslagen, gekoppeld aan ${merchant} ${formatCents(cents)}`, lang);

// Task 11 (Weekly review meta, "7 – 13 sep"). Same-month range: `startDay` is the bare day-of-month
// (the prototype drops the repeated month name), `endLabel` the full Dutch-source day label
// (formatDay(iso, 'nl')). Only the demo's own "7 – 13 sep" is a literal dictionary entry (i18n/patterns.json
// has no generic day-range rule), so any other pair degrades to a partial token pass.
export const weekRange = (startDay: string, endLabel: string, lang?: Lang) => tr(`${startDay} – ${endLabel}`, lang);

// Weekly review's "Variabel" kv value ("€ 218 van € 253"): spent/limit are already-formatted amount
// strings (formatCents). i18n/patterns.json has a real (non-"(function)") rule for this exact shape
// (`^(€ [\d.,]+) van (€ [\d.,]+)$`), so this fully translates for any pair, not just the demo's.
export const ofAmount = (spent: string, limit: string, lang?: Lang) => tr(`${spent} van ${limit}`, lang);

// A pending purchase's instalment plan ("3 × € 34,33 · volgende 5 okt", TransactionRow's third line).
// dayNl is a Dutch-source day label (formatDay(iso, 'nl')). i18n/patterns.json has a real rule for this
// shape (prototype/parts/10-extra-i18n.html), so any count, amount and day translates, not just the demo's.
export const klarnaPlan = (parts: number, partCents: number, dayNl: string, lang?: Lang) =>
  tr(`${parts} × ${formatCents(partCents)} · volgende ${dayNl}`, lang);

// Task 4 (Settings: Banks, Add bank, Bank accounts). None of these have an i18n/patterns.json rule
// (checked: no rule source mentions "Naar", "Verbinding met" or "logt in bij") — like categoryAfter/
// categorySaved above, they're hand-ported templates, each verified against a literal dictionary id
// the prototype's own demo values already produced (naar-ing "Naar ING"/"To ING"/"إلى ING",
// je-logt-in-bij-ing-in-de-browser-kompas-ziet-all..., verbinding-met-abn-amro-verbreken, and
// ing-gekoppeld-1-rekening) so the non-demo-bank case (Rabobank, Triodos, ...) generalises correctly
// instead of falling back to tr()'s word-by-word token pass (which would leave "Naar Rabobank"
// untranslated — "Naar" alone isn't a dictionary entry).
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
export const consentBody = (name: string, lang: Lang = useSession.getState().lang) => CONSENT_BODY_TEMPLATE[lang](name);

const DISCONNECT_BANK_TEMPLATE: Record<Lang, (name: string) => string> = {
  nl: (n) => `Verbinding met ${n} verbreken?`,
  en: (n) => `Disconnect ${n}?`,
  ar: (n) => `قطع الاتصال بـ ${n}؟`,
};
export const disconnectBank = (name: string, lang: Lang = useSession.getState().lang) => DISCONNECT_BANK_TEMPLATE[lang](name);

// dlg-consent's primary-action toast ("ING gekoppeld, 1 rekening" -> ing-gekoppeld-1-rekening confirms
// the en/ar word order below). ponytail: the brief only ever calls bankLinked(name, 1) — the Arabic
// n!==1 branch doesn't apply real numeral agreement (dual/3-10 plural/11+ accusative, see
// docs/DECISIONS.md's rule used elsewhere in this file); upgrade to a per-count table like
// expiresInDays/wishesToDecide if a future caller passes a different count.
const BANK_LINKED_TEMPLATE: Record<Lang, (name: string, n: number) => string> = {
  nl: (name, n) => `${name} gekoppeld, ${n} ${plural(n, 'rekening', 'rekeningen')}`,
  en: (name, n) => `${name} connected, ${n} ${plural(n, 'account', 'accounts')}`,
  ar: (name, n) => `رُبط ${name}، ${n === 1 ? 'حساب واحد' : `${n} حسابات`}`,
};
export const bankLinked = (name: string, n: number, lang: Lang = useSession.getState().lang) => BANK_LINKED_TEMPLATE[lang](name, n);

// Bank account row's l2 (LtrText, prototype/parts/4-insights-settings.html:164-165): ibanMasked and the
// amount never translate (AGENTS.md §3), "bijgewerkt HH:MM" goes through the real patterns.json rule via
// updatedAt() above. "doel" has no patterns.json rule (a bare dictionary word, id "doel", capitalised
// "Target"/"Doel" for field-label use) so its lowercase mid-sentence form is hand-ported here, same
// tradeoff as GOAL_WORD-shaped tables elsewhere in this file.
const GOAL_WORD: Record<Lang, string> = { nl: 'doel', en: 'target', ar: 'الهدف' };
export const accountLine = (ibanMasked: string, time: string, cents: number, goal?: string, lang: Lang = useSession.getState().lang) => {
  const base = `${ibanMasked} · ${updatedAt(time, lang)} · ${formatCents(cents)}`;
  return goal ? `${base} · ${GOAL_WORD[lang]} ${goal}` : base;
};

// Task 6 (Settings: AI/Import/Backup). Sheet/AiTest's misclassified rows ("Boodschappen → verwacht
// Koffie & snacks"): got/expected are the raw Dutch category labels. All three of the demo's own pairs
// are literal dictionary entries (i18n/patterns.json has no generic "X → verwacht Y" rule), so any other
// pair degrades to a partial token pass, same tradeoff as linkedTo/receiptSavedLinked above.
export const expectedCategory = (got: string, expected: string, lang?: Lang) => tr(`${got} → verwacht ${expected}`, lang);

// Dialog/dlg-restore's body ("Dit vervangt alle gegevens op deze telefoon met de back-up van gisteren
// 14:00."). `when` is the raw Dutch backup-label source (like accountsCount's dayLabel); only the demo's
// own "gisteren 14:00" is a literal dictionary entry.
export const restoreBody = (when: string, lang?: Lang) => tr(`Dit vervangt alle gegevens op deze telefoon met de back-up van ${when}.`, lang);

// Sheet/ProviderPicker's API-key field label ("API-sleutel (DeepSeek)"). `provider` is the provider's
// displayName (config/providers.json, not translated); only "DeepSeek" is a literal dictionary entry —
// any other provider degrades to a partial token pass ("API key (OpenRouter)").
export const apiKeyFor = (provider: string, lang?: Lang) => tr(`API-sleutel (${provider})`, lang);
