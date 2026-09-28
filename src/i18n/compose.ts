// The only file under src/ that may contain Dutch literals. Every composed sentence
// the UI shows is a named function here, so the string audit can list them.
// Each composer builds the Dutch source and hands it to tr(); the matching rule lives in
// the prototype (prototype/parts/9-i18n.html, 10-extra-i18n.html) and is exported to
// i18n/patterns.json. Dutch plurals are decided here — a regex replacement cannot.
import { t, tr, isolateAmounts } from './index';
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
// kompas-ui-spec.md §4 DayBars / Sky (24 Sep 2026).
export const perDayAverage = (amount: string, lang?: Lang) => tr(`${amount} per dag gemiddeld`, lang);
export const perDay = (amount: string, lang?: Lang) => tr(`${amount} per dag`, lang);
export const daysLeftLower = (n: number, lang?: Lang) => tr(`nog ${n} dagen`, lang);
export const todayLower = (lang?: Lang) => tr('vandaag', lang);
export const paceWord = (status: 'fine' | 'tight', lang?: Lang) => tr(status === 'fine' ? 'op schema' : 'voor op schema', lang);
// Breakdown's delta sentence ("+ € 120 ten opzichte van vorige periode"); `amount` is already signed.
export const deltaVsLastPeriod = (amount: string, lang?: Lang) => `${tr(amount, lang)} ${tr('ten opzichte van vorige periode', lang)}`;
// The two wrap items of `.fig .m`: "€ 680 van € 1.830" and "betaald".
export const paidOf = (paid: string, total: string, lang?: Lang): [string, string] => [tr(`${paid} van ${total}`, lang), tr('betaald', lang)];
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
// Plan hub's own count chip (task-6-brief.md), same "plain count" shape as fixedCostsCount above.
export const incomeCount = (n: number, lang?: Lang) => tr(`${n} inkomen`, lang);
// label is the raw (Dutch) commitment label from data (e.g. "Huur"); dayLabel is its Dutch due-date source.
export const commitmentDue = (label: string, dayLabel: string, lang?: Lang) => tr(`${label}, ${dayLabel}`, lang);

// Tab and filter badges: "<label> · <count>". Only these labels have a rule.
export type BadgeLabel = 'Te controleren' | 'Actief' | 'Voorgesteld' | 'Geblokkeerd' | 'E-mail' | 'Vaste lasten';
export const tabBadge = (label: BadgeLabel, n: number, lang?: Lang) => tr(`${label} · ${n}`, lang);
export const confirmAllHighConfidence = (n: number, lang?: Lang) => tr(`Bevestig alles met hoge zekerheid (${n})`, lang);
export const inboxUnread = (n: number, lang?: Lang) => tr(`Inbox, ${n} ongelezen`, lang);
export const moreItems = (n: number, lang?: Lang) => tr(`… ${n} meer`, lang);
// Settings → E-mail's Afzenders meta ("12 actief", closeout #54); rule pair in patterns.json.
export const activeCount = (n: number, lang?: Lang) => tr(`${n} actief`, lang);
// Transactions' search-empty state (prototype/parts/7-js.html renderTx()): i18n/patterns.json has a
// real rule for an arbitrary query, so this fully translates for any search text.
export const nothingFoundFor = (q: string, lang?: Lang) => tr(`Niets gevonden voor '${q}'`, lang);

// PaceRuler's accessibility label. Ports a prototype JS-function rule that tr() cannot apply:
// i18n/patterns.json marks /^(.+), (\d+) van (\d+) euro, (.+)$/ as the "(function)" sentinel
// (prototype/parts/9-i18n.html:40, 8-ar.html:38), so src/i18n/index.ts skips it at runtime.
export const RULER_STATUS_WORD: Record<Lang, Record<'fine' | 'tight' | 'over', string>> = {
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
  isolateAmounts(CATEGORY_AFTER_TEMPLATE[lang](tr(category, lang), afterAmount, limitAmount), lang);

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

// Sheet/ItemEdit's note under the product field: the other items with the same normalised name that the
// correction also changes. One has its own sentence; the demo's "3" is a dictionary literal.
export const alsoAppliedToEarlier = (n: number, lang?: Lang) =>
  n === 1 ? t('wordt-ook-toegepast-op-1-eerder-artikel-met-deze', lang) : tr(`Wordt ook toegepast op ${n} eerdere artikelen met dezelfde naam.`, lang);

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

// Phase 5, SettingsBank on real data: "Opent ABN AMRO in de browser" (renew consent) and "Toestemming geldig
// tot 12 mrt 2027" from the connection's ISO valid-until; both demo values are dictionary literals.
export const opensInBrowser = (name: string, lang?: Lang) => tr(`Opent ${name} in de browser`, lang);
const MONTHS_NL = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
export const consentValidUntil = (validUntil: string, lang?: Lang) => {
  const [y, m, d] = validUntil.slice(0, 10).split('-').map(Number);
  return tr(`Toestemming geldig tot ${d} ${MONTHS_NL[m - 1]} ${y}`, lang);
};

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
// The same dialog for a backup file whose name carries no date (renamed by the owner): it names the file.
export const restoreBodyFile = (fileName: string, lang?: Lang) => tr(`Dit vervangt alle gegevens op deze telefoon met het back-upbestand ${fileName}.`, lang);

// Sheet/ProviderPicker's API-key field label ("API-sleutel (DeepSeek)"). `provider` is the provider's
// displayName (config/providers.json, not translated); only "DeepSeek" is a literal dictionary entry —
// any other provider degrades to a partial token pass ("API key (OpenRouter)").
export const apiKeyFor = (provider: string, lang?: Lang) => tr(`API-sleutel (${provider})`, lang);

// Settings → Diagnose on real data (closeout #57). Both have a patterns.json rule
// (prototype/parts/10-extra-i18n.html), so any count and time translate. `time` is formatTime()'s "HH:MM".
export const bankRequestsToday = (used: number, cap: number, lang?: Lang) => tr(`Bankverzoeken vandaag: ${used} van ${cap}`, lang);
// Settings → Import's count line ("1.842 nieuw, 0 dubbel, 2 rekeningen"); the new count takes a thousands dot.
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
export const importCounts = (newCount: number, dupCount: number, accounts: number, lang?: Lang) =>
  tr(`${thousands(newCount)} nieuw, ${dupCount} dubbel, ${accounts} ${plural(accounts, 'rekening', 'rekeningen')}`, lang);
// AiTest's summary ("47 van 50 juist · 1,8 s gemiddeld · € 0,002 per 100"); no price known → "—".
export const evalSummary = (correct: number, total: number, avgMs: number, costPer100: number | null, lang?: Lang) =>
  tr(`${correct} van ${total} juist · ${(avgMs / 1000).toFixed(1).replace('.', ',')} s gemiddeld · ${costPer100 == null ? '—' : `€ ${costPer100.toFixed(3).replace('.', ',')}`} per 100`, lang);
// Back-up → "Nu back-uppen" toast ("Back-up gemaakt, 4,2 MB"): decimal megabytes, one decimal, Dutch comma.
export const backupMade = (bytes: number, lang?: Lang) => tr(`Back-up gemaakt, ${(bytes / 1_000_000).toFixed(1).replace('.', ',')} MB`, lang);
// Diagnose's AI line ("AI-aanroepen deze maand: 12 · 3.400 tokens"); the token count takes a thousands dot.
export const aiCallsThisMonth = (calls: number, tokens: number, lang?: Lang) => tr(`AI-aanroepen deze maand: ${calls} · ${thousands(tokens)} tokens`, lang);
// Deferred item 2: Diagnose's AI calls this month per task, in Settings → AI's order; the owner's-model mail tasks
// count as one "E-mail", the TypeSafe Jev mail check (llm_calls task `mailTriage`) as "E-mailcontrole". A task
// without calls is left out; no calls at all → null (no line). Jev everywhere: the new Jev areas
// (H1 `recurringKind`, M3 `paymentMethod`, M4 `refundMatch`, M5 `wishMatch`, M6 `senderDiscovery`) count under the generic "Overig" until
// they get labels of their own (English-first strings, prototype first); H3's
// product pick (`receiptProduct`) counts with the item classification it continues, M8's tone guard with the
// explanations it checks, M9's routing with the chat.
const TASK_ORDER: [string[], string][] = [[['categorise'], 'categoriseren'], [['receiptVision'], 'bonnen-lezen'], [['itemKinds', 'receiptProduct'], 'artikelen-indelen'], [['explain', 'toneGuard'], 'uitleg'], [['chat', 'chatRouting'], 'chat'], [['mailClassify', 'mailExtract', 'mailTask'], 'e-mail-2'], [['mailTriage'], 'e-mailcontrole'], [['recurringKind', 'paymentMethod', 'refundMatch', 'wishMatch', 'senderDiscovery'], 'overig']];
export function aiCallsPerTask(byTask: Record<string, number>, lang: Lang): string | null {
  const parts = TASK_ORDER.map(([keys, id]) => [t(id, lang), keys.reduce((a, k) => a + (byTask[k] ?? 0), 0)] as const).filter(([, n]) => n > 0);
  return parts.length ? `${t('per-taak', lang)}: ${parts.map(([label, n]) => `${label} ${n}`).join(' · ')}` : null;
}
// Deferred item 4: the last sync's duration, one decimal (Dutch comma in every language, as the other figures).
export const lastSyncDuration = (ms: number, lang?: Lang) => tr(`Laatste sync: ${(Math.round(ms / 100) / 10).toFixed(1).replace('.', ',')} s`, lang);
export const syncResult = (time: string, newCount: number, dupCount: number, lang?: Lang) => tr(`${time} · ${newCount} nieuw, ${dupCount} dubbel`, lang);

// Meldingen → "Demp 24 uur" toast (closeout #59, Phase 6a Task 5): `time` is formatTime() of the instant
// muteFor24h() returns. patterns.json has the rule, so any time translates.
export const mutedUntil = (time: string, lang?: Lang) => tr(`Gedempt tot morgen ${time}`, lang);
// Task 3 (ConfirmCard/SenderCard/LiabilityCard/WhatIfResult + the seven plan sheets). No patterns.json
// rule covers an arbitrary name/amount pair, so wishTitle degrades to a partial token pass outside the
// demo's own "Sneakers · € 80" (which is also the literal id's own value — see i18n/en.json's null EN
// entry for "sneakers-eur-80"/"sneakers", reported as a missing-string concern in the task report).
export const wishTitle = (name: string, cents: number, lang?: Lang) => tr(`${name} · ${formatCents(cents, { whole: true })}`, lang);
// WishDecide's meta ("Geparkeerd op 6 sep"): dayLabel is a Dutch-source day label, same convention as
// receiptSource/accountsCount above; only the demo's own "6 sep" is a literal dictionary entry.
export const parkedOn = (dayLabel: string, lang?: Lang) => tr(`Geparkeerd op ${dayLabel}`, lang);
// WishDecide's "Nog 7 dagen" toast ("Nog 7 dagen, tot 20 sep"): literal for the demo's own 7/"20 sep" pair.
export const moreDaysUntil = (n: number, dayLabel: string, lang?: Lang) => tr(`Nog ${n} dagen, tot ${dayLabel}`, lang);
// Phase 6b wishlist (§15.5): the Wish sheet's toast and WishDecide's Gekocht toast (the category name is translated
// on its own, the named() placeholder technique).
// Phase 6b payday banner (§15.2): "Salaris ontvangen. Zet € 250 apart voor Buffer." / "Periodieke overboeking op de 25e".
export const salaryReceivedSetAside = (amount: string, goal: string, lang?: Lang) => tr(`Salaris ontvangen. Zet ${amount} apart voor ${goal}.`, lang);
export const standingOrderOn = (day: number, lang?: Lang) => tr(`Periodieke overboeking op de ${day}e`, lang);
// Phase 6b weekly review (§15.6): "Top 3: Albert Heijn € 67, …" and an upcoming row "Odido, 15 sep".
export const topMerchants = (rows: { name: string; amount: string }[], lang?: Lang) => tr(`Top 3: ${rows.map((r) => `${r.name} ${r.amount}`).join(', ')}`, lang);
export const labelOnDay = (label: string, dayLabel: string, lang?: Lang) => tr(`${label}, ${dayLabel}`, lang);
// First-run checklist (kompas-ui-spec.md §5.1): "Nog 3 stappen" and "1 van 4".
export const stepsToGo = (n: number, lang?: Lang) => tr(`Nog ${n} ${plural(n, 'stap', 'stappen')}`, lang);
export const stepsDone = (done: number, total: number, lang?: Lang) => tr(`${done} van ${total}`, lang);
export const parkedUntil = (dayLabel: string, lang?: Lang) => tr(`Geparkeerd tot ${dayLabel}`, lang);
export const boughtAs = (categoryLabel: string, lang?: Lang) => tr('Gekocht, genoteerd als NAME', lang).replace('NAME', tr(categoryLabel, lang));
// SenderCard's title ("Afzender toevoegen? bol.com" / "... Thuisbezorgd"): literal for the demo's own
// two senders; any other name degrades to a partial token pass.
export const addSender = (name: string, lang?: Lang) => tr(`Afzender toevoegen? ${name}`, lang);
// SenderCard's "Toevoegen" toast (task-6-brief.md senderAdded): any count (10-extra-i18n.html rule), one singular.
// A proper name or a mail's own title goes into a sentence verbatim: the sentence is translated around the WAARDE
// placeholder and the value is put in afterwards, so the word-level pass never touches it ("Gemeente" stays).
const verbatim = (sentence: string, value: string, lang: Lang = useSession.getState().lang) => isolateAmounts(tr(sentence, lang).replace('WAARDE', () => value), lang);
// Te doen (mail triage): the task's title as read from the mail (its own language), or — no subject and no
// extraction — named after the sender (displayNameFor(task.sender)) in the owner's language, the name verbatim.
export const taskTitle = (title: string, senderName: string, lang?: Lang) => (title.trim() ? title : verbatim('Mail van WAARDE', senderName, lang));
export const senderAdded = (n: number, lang?: Lang) => tr(n === 1 ? 'Afzender toegevoegd, 1 bestelling gelezen' : `Afzender toegevoegd, ${n} bestellingen gelezen`, lang);
// GoalEdit's "Saldo" segment ("Spaarrekening NL•• 5678"): literal for the demo's own account mask.
export const savingsAccount = (mask: string, lang?: Lang) => tr(`Spaarrekening ${mask}`, lang);
// LiabilityCard's "Volgende termijn"/"Laatste betaling" values ("€ 103,00 · 5 okt"): amount is an
// already-formatted string (formatCents), dayLabel a Dutch-source day label. No patterns.json rule
// covers this shape, but tokenPass's own day-month rule (src/i18n/index.ts) translates the embedded
// date generically, so this fully translates for any amount/day pair, not just the demo's own two.
export const amountOn = (amount: string, dayLabel: string, lang?: Lang) => tr(`${amount} · ${dayLabel}`, lang);
// Stage D2 (Plan/Insights, Task 5). dayLabel arguments are Dutch-source (formatDay(iso, 'nl')), same
// convention as Task 7/8's composers. `betaald` has a real word-level pattern rule
// (i18n/patterns.json `/\bbetaald\b/g` -> "paid"/"مدفوع"), mirroring `expectedOn`'s `/\bverwacht\b/g`.
export const paidOn = (dayLabel: string, lang?: Lang) => tr(`betaald ${dayLabel}`, lang);

// Plan hub row values (prototype/parts/3-scan-plan.html Screen/Plan). Each of these composed sentences
// is also the prototype's own literal demo text (a real dictionary id already exists for the exact demo
// values), so it translates perfectly for the demo and degrades to a partial token pass for any other
// amount/count/day, same tradeoff as accountsCount/dayOrdinal above.
// Today's payday banner before a payday is set: the detected main income ("Gevonden: € 3.300 op de 24e").
export const foundOnDay = (amount: string, day: number, lang?: Lang) => tr(`Gevonden: ${amount} op de ${day}e`, lang);
export const incomeOnPayday = (amount: string, day: number, lang?: Lang) => tr(`${amount} op de ${day}e`, lang);
export const fixedMonthlyPosts = (amount: string, n: number, lang?: Lang) => tr(`${amount} per maand, ${n} ${plural(n, 'post', 'posten')}`, lang);
export const setAsideMonthly = (amount: string, lang?: Lang) => tr(`${amount} per maand opzij`, lang);
// Task 8 (PlanWhatIf toggles): "€ 29 per maand" / "€ 12 per maand" — same demo-literal tradeoff as the
// composers above (exact dictionary ids eur-29-per-maand / eur-12-per-maand, from GYM_CENTS/NETFLIX_CENTS).
export const perMonth = (amount: string, lang?: Lang) => tr(`${amount} per maand`, lang);
export const bufferPct = (pct: number, lang?: Lang) => tr(`Buffer ${pct} %`, lang);
export const parkedAmount = (amount: string, lang?: Lang) => tr(`${amount} geparkeerd`, lang);
// kindLabel is a Dutch-source category/contract-kind word (e.g. t('energie', 'nl') = "Energie").
export const contractEndingShort = (kindLabel: string, dayLabel: string, lang?: Lang) => tr(`${kindLabel} loopt af ${dayLabel}`, lang);
// The Contracts screen's own chip has no kind prefix (the row's own name already carries it) — Screen/
// PlanContracts' "loopt af 1 mrt" (prototype/parts/4b-extra-screens.html:244), vs the Plan hub's fuller
// "Energie loopt af 1 mrt" (contractEndingShort above). task-5-fix1.md ruling R3.
export const endsOn = (dayLabel: string, lang?: Lang) => tr(`loopt af ${dayLabel}`, lang);
// Contracts/liabilities per-row second line, built from the row's own Dutch-source suffix (fixture notes:
// "opzegtermijn 30 dagen" / "overstappen 12 nov – 31 dec" / "maandelijks opzegbaar" / "loopt af 1 jun" —
// each a literal prototype string with no shared formula across all five, task-5-fix1.md ruling R4).
export const perMonthNote = (amount: string, noteNl: string, lang?: Lang) => tr(`${amount} per maand · ${noteNl}`, lang);
// Phase 6a Task 10 (F24): a real contract's second line, composed from its own dates (the five shapes above).
// The amount prefix is left off when no fixed cost is linked. Day labels are Dutch-source (formatDay 'nl').
const contractLine = (amount: string | null, noteNl: string, lang?: Lang) => tr(amount ? `${amount} per maand · ${noteNl}` : noteNl, lang);
export const contractNotice = (amount: string | null, days: number, lang?: Lang) => contractLine(amount, `opzegtermijn ${days} dagen`, lang);
export const contractSwitch = (amount: string | null, from: string, to: string, lang?: Lang) => contractLine(amount, `overstappen ${from} – ${to}`, lang);
export const contractEndsNotice = (amount: string | null, day: string, days: number, lang?: Lang) => contractLine(amount, days > 0 ? `loopt af ${day}, opzegtermijn ${days} dagen` : `loopt af ${day}`, lang);
export const contractMonthly = (amount: string | null, lang?: Lang) => contractLine(amount, 'maandelijks opzegbaar', lang);
// Sheet/ContractEdit's info line (5b-extra-sheets.html): the two reminders of contractAlertDates.
export const contractReminderLine = (deadlineDay: string, lang?: Lang) => tr(`Melding 14 dagen vóór de opzegdeadline (${deadlineDay}) en op de dag zelf.`, lang);

// PlanIncome's primary-source subtitle ("maandelijks, 24e", prototype/parts/4b-extra-screens.html:173).
// A dictionary literal for the demo's own day (added via the design-change path, task-5-fix1.md ruling
// R7): EN "monthly, 24th", AR "شهريًا، يوم 24" — a proper ordinal/comma, not what the bare
// `/\bmaandelijks\b/g` word rule alone produces (it only translates "maandelijks" and leaves ", 24e" and
// its punctuation as-is). Any other day degrades to that partial token pass.
export const monthlyOnDay = (day: number, lang?: Lang) => tr(`maandelijks, ${day}e`, lang);
// PlanFixedDetail's "Woningstichting · maandelijks, 24e" (prototype/parts/4b-extra-screens.html:191) — the
// same literal with a provider prefix, its own dictionary entry (not composed from monthlyOnDay's output,
// which would double-translate). Any other provider/day degrades the same way.
export const commitmentMonthlyOnDay = (provider: string, day: number, lang?: Lang) => tr(`${provider} · maandelijks, ${day}e`, lang);

// PlanBudgets/PlanProposal narration and PlanIncome/PlanLiabilities/PlanContracts meta lines (Task 5
// hooks). Each composed sentence below is also a literal prototype demo string with its own dictionary
// id, so it translates exactly for the demo's own values and degrades to a partial token pass otherwise.
export const perPeriodRange = (amount: string, startLabel: string, endLabel: string, lang?: Lang) =>
  tr(`${amount} per periode · ${startLabel} – ${endLabel}`, lang);
export const perMonthOnTrack = (amount: string, lang?: Lang) => tr(`${amount} per maand · op koers`, lang);
export const outstandingAtProvider = (amount: string, n: number, nextDayLabel: string, lang?: Lang) =>
  tr(`${amount} bij ${n} ${plural(n, 'aanbieder', 'aanbieders')} · volgende termijn ${nextDayLabel}`, lang);
export const contractsSummary = (n: number, endingSoon: number, lang?: Lang) =>
  tr(`${n} ${plural(n, 'contract', 'contracten')} · ${endingSoon} loopt binnenkort af`, lang);
export const incomeMonthlyOnDay = (amount: string, day: number, lang?: Lang) => tr(`${amount} per maand · salarisdag de ${day}e`, lang);
// PlanIncome's per-source subtitle for a yearly source (demo: "jaarlijks, mei" / "jaarlijks, december ·
// niet bevestigd"). monthLabel is Dutch-source (formatDay-style month name via i18n/months.json).
export const yearlyInMonth = (monthLabel: string, confirmed: boolean, lang?: Lang) =>
  tr(confirmed ? `jaarlijks, ${monthLabel}` : `jaarlijks, ${monthLabel} · niet bevestigd`, lang);

// PlanGoals' Buffer kv ("€ 960" + "van € 3.000 · 32 %", two separate DOM nodes — task-5-fix1.md minors)
// and a parked goal's "na buffer" sub-label (shown while its own monthly contribution is 0, waiting for
// the buffer to fill first).
export const ofTargetPct = (targetAmount: string, pct: number, lang?: Lang) => tr(`van ${targetAmount} · ${pct} %`, lang);
export const afterBufferNote = (amount: string, lang?: Lang) => tr(`${amount} · na buffer`, lang);

// PlanProvisions' real (non-demo) cost-row text — the demo's own 3 rows use a literal dictionary id per
// row (src/data/demo/provisions.ts) instead, since no formula reproduces those three exactly (task-5-
// fix1.md ruling R4). A real provision translates fully for any month/amount: the prototype has an
// anchored rule for each shape (9-i18n.html / 8-ar.html, "per jaar" and "/mnd") and a dictionary entry
// for every full month name (10-extra-i18n.html).
export const provisionAnnual = (monthLabel: string, amount: string, lang?: Lang) => tr(`${monthLabel} · ${amount} per jaar`, lang);
export const perMonthSetAside = (amount: string, lang?: Lang) => tr(`${amount} /mnd`, lang);

// PlanFixed's own summary line ("€ 1.830 per maand · deze periode betaald € 680, nog € 1.150") — the
// demo's own literal has a dictionary id (task-5-fix1.md), real (non-demo) totals compose through here
// instead (task-5-fix2.md ruling W4) and translate through their own anchored prototype rule.
export const fixedSummary = (total: string, paid: string, remaining: string, lang?: Lang) =>
  tr(`${total} per maand · deze periode betaald ${paid}, nog ${remaining}`, lang);

// PlanHub/PlanBudgets' own "€ 1.120 per periode" — same demo-literal-vs-real split as fixedSummary.
export const perPeriod = (amount: string, lang?: Lang) => tr(`${amount} per periode`, lang);
// PlanFixedDetail's "Niet meer actief" dialog title and toast for any commitment (label is the raw Dutch
// label); Huur's own demo literals ("Huur niet meer actief?") are exact dictionary hits.
export const noLongerActiveQuestion = (label: string, lang?: Lang) => tr(`${label} niet meer actief?`, lang);
export const setInactive = (label: string, lang?: Lang) => tr(`${label} op niet actief gezet`, lang);
// Stage D2 Task 10 (Insights overview/category/leaks/health) and Task 11 (groceries tree, subcategory,
// product, movers, compare) share this one: CycleSelector's "24 aug – 23 sep" (4-insights-settings.html:5)
// is the same "start – end" shape Task 11's groceries/subcategory/compare headers use. startLabel/
// endLabel are Dutch-source day labels (formatDay(iso, 'nl')), same convention as weekRange above; no
// dedicated regex rule, but tokenPass's own day-month rule (src/i18n/index.ts) translates each embedded
// date regardless, so this fully translates for any pair, not just the demo's own "24 aug – 23 sep".
// InsightsCategory's reference chip ("Nibud € 420", prototype/parts/7-js.html:174). The amount isolate no
// longer takes the space before an unsigned amount (review I1), so in Arabic this is "Nibud ⁦€ 420⁩" and
// reads "€ 420 Nibud" — the root-cause fix for triage #13's "€ 420Nibud".
export const nibudReference = (amount: string, lang?: Lang) => tr(`Nibud ${amount}`, lang);
// Accounts sheet's savings-account sub line ("NL•• •••• 5678 · spaardoel Buffer", 5b-extra-sheets.html:9):
// goalLabel is the raw Dutch goal label; the prototype has an anchored rule for any IBAN/goal.
export const savingsGoalSub = (ibanMasked: string, goalLabel: string, lang?: Lang) => tr(`${ibanMasked} · spaardoel ${goalLabel}`, lang);
export const cycleRange = (startLabel: string, endLabel: string, lang?: Lang) => tr(`${startLabel} – ${endLabel}`, lang);
export const rangeVsPrevious = (startLabel: string, endLabel: string, lang?: Lang) => tr(`${startLabel} – ${endLabel} tegenover de vorige periode`, lang);

// InsightsGroceries' headline chip ("van € 480 · op schema"): amount is an already-formatted string
// (formatCents), reusing RULER_STATUS_WORD's Dutch status words (PaceRuler's own accessibility label,
// rulerLabel above, already sources the same three words). i18n/patterns.json has no generic rule for
// this shape, so it fully translates for the demo's own "fine"/€ 480 pair and degrades to a partial
// token pass for any other amount/status, same tradeoff as the composers above.
export const ofLimitOnTrack = (amount: string, status: 'fine' | 'tight' | 'over', lang?: Lang) => tr(`van ${amount} · ${RULER_STATUS_WORD.nl[status]}`, lang);

// InsightsGroceries' CoverageBar note ("€ 69 zonder bon · scan of koppel bonnen om alles te zien"):
// amount is an already-formatted string. Literal for the demo's own € 69; degrades to a partial token
// pass for any other amount, same tradeoff as the composers above.
export const withoutReceiptNote = (amount: string, lang?: Lang) => tr(`${amount} zonder bon · scan of koppel bonnen om alles te zien`, lang);

// InsightsGroceries' BasketCompare row ("dekking 83 %"): i18n/patterns.json has no generic rule, but the
// demo's own three coverage values (83/70/90) each have a literal dictionary id, so this fully
// translates for the demo and degrades to a partial token pass otherwise.
export const coverage = (pct: number, lang?: Lang) => tr(`dekking ${pct} %`, lang);
// Deferred item 6: "Mandje vergelijken"'s intro with the real number of staples (the prototype's 30 in the demo).
export const basketIntro = (n: number, lang?: Lang) => tr(n === 1 ? 'Je 1 vaste boodschap tegen de laatste prijs per winkel.' : `Je ${n} vaste boodschappen tegen de laatste prijs per winkel.`, lang);

// InsightsSubcategory's headline meta ("13 % van boodschappen · 9 bezoeken"). parentLabel is Dutch-source
// (the parent category's own name). i18n/patterns.json has no generic rule for this shape, but the demo's
// own 13/boodschappen/9 combination has a literal dictionary id, so it fully translates for the demo and
// degrades to a partial token pass for any other combination, same tradeoff as the composers above.
export const shareOfParentVisits = (pct: number, parentLabel: string, visits: number, lang?: Lang) =>
  tr(`${pct} % van ${parentLabel} · ${visits} ${plural(visits, 'bezoek', 'bezoeken')}`, lang);
// InsightsSubcategory's delta chip ("+ € 6,10 vs vorige periode"): deltaText is the row's own Dutch-source
// delta ("+ € 6,10", "± 0", "− € 4,20"), same source as GroceriesRow.delta. Literal for the demo's own
// Fruit row; degrades to a partial token pass for any other delta text.
export const vsPreviousPeriod = (deltaText: string, lang?: Lang) => tr(`${deltaText} vs vorige periode`, lang);
// InsightsSubcategory's median chip ("mediaan 6 periodes € 37"): amount is an already-formatted string.
// Literal for the demo's own € 37; degrades to a partial token pass for any other amount.
export const median6Periods = (amount: string, lang?: Lang) => tr(`mediaan 6 periodes ${amount}`, lang);

// InsightsSubcategory's product rows ("6× gekocht"). i18n/patterns.json has a real (non-"(function)")
// rule for this exact shape (`^(\d+)× gekocht$`), so this fully translates for any count.
export const boughtTimes = (n: number, lang?: Lang) => tr(`${n}× gekocht`, lang);

// InsightsCategory's kv meta ("deze periode, 21 van 31 dagen", 4-insights-settings.html:40) — has its
// own literal dictionary entry for the demo's 21/31, so this composer's tr() call hits that exact
// string; any other elapsed/total falls through to tokenPass (day/month words only, no plural rule).
export const thisPeriodDays = (elapsed: number, total: number, lang?: Lang) => tr(`deze periode, ${elapsed} van ${total} dagen`, lang);
// Insights overview's OnlineShare pct line ("33 % van variabel", 4-insights-settings.html:19) — has its
// own literal dictionary entry for the demo's 33.
export const pctOfVariable = (pct: number, lang?: Lang) => tr(`${pct} % van variabel`, lang);

// Settings on real data (closeout B). Every one has a patterns.json rule (prototype/parts/9-i18n.html and
// 8-ar.html, ahead of the global fragments), so any count, time or day translates; 1 is a dictionary entry.
export const connectionsCount = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'koppeling', 'koppelingen')}`, lang);
export const camtAccounts = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'rekening', 'rekeningen')} · geen koppeling`, lang);
export const photoReceipts = (n: number, lang?: Lang) => tr(`scan met de camera · ${n} ${plural(n, 'bon', 'bonnen')} deze periode`, lang);
export const receiptSourcesState = (lidl: boolean, ah: boolean, jumbo: boolean, lang?: Lang) => {
  const mark = (on: boolean) => (on ? '✓' : '–');
  return tr(`Lidl ${mark(lidl)}, AH ${mark(ah)}, Jumbo ${mark(jumbo)}`, lang);
};
// Language names are shown in their own script, as on the Language screen's Segmented control.
const LANG_NAME: Record<Lang, string> = { en: 'English', nl: 'Nederlands', ar: 'العربية' };
const THEME_NL = { light: 'licht', dark: 'donker', system: 'systeem' } as const;
export const languageTheme = (shown: Lang, mode: keyof typeof THEME_NL, lang?: Lang) => tr(`${LANG_NAME[shown]}, ${THEME_NL[mode]}`, lang);
export const quietHoursValue = (from: string, to: string, lang?: Lang) => tr(`stil ${from}–${to}`, lang);
// dayNl is relativeDay(iso, now, 'nl') ("vandaag", "gisteren", "12 sep"); time is formatTime()'s "HH:MM".
export const lastBackup = (dayNl: string, time: string, lang?: Lang) => tr(`laatste: ${dayNl} ${time}`, lang);
// Back-up's history row and restore source ("gisteren 14:00", "1 mrt 09:15"); with 'nl' it is the Dutch
// source restoreBody() takes.
export const backupWhen = (dayNl: string, time: string, lang?: Lang) => tr(`${dayNl} ${time}`, lang);
// Settings → Banken's summary line ("2 koppelingen · 3 rekeningen"): each half has its own rule.
export const connectionsSummary = (connections: number, accounts: number, lang?: Lang) =>
  `${connectionsCount(connections, lang)} · ${accountsCount(accounts, undefined, lang)}`;
// InsightsLeaks' intro over the real leak total (prototype rule after `stil`, 9-i18n.html / 8-ar.html).
export const leaksIntro = (amount: string, lang?: Lang) => tr(`Kleine, vaak terugkerende uitgaven. Samen ${amount} deze periode.`, lang);
// InsightsCategory's chart legend over the real median and Nibud reference.
export const medianLegend = (median: string, reference: string, lang?: Lang) => tr(`Doorgetrokken lijn: jouw mediaan ${median} · gestippeld: Nibud ${reference}`, lang);

// Plan → Budgetten's Nibud line ("Nibud: alleen, € 2.000–2.750", §5.11). The band is its own dictionary entry
// ("tot € 2.000", "meer dan € 3.500"), so it is translated apart and put in the rule's place.
const HOUSEHOLD_NL = { single: 'alleen', couple: 'samen', 'family-2': 'gezin' } as const;
export const INCOME_BAND_NL = { 'tot-2000': 'tot € 2.000', '2000-2750': '€ 2.000–2.750', '2750-3500': '€ 2.750–3.500', 'meer-3500': 'meer dan € 3.500' } as const;
export const nibudProfileLine = (household: keyof typeof HOUSEHOLD_NL, band: keyof typeof INCOME_BAND_NL, lang?: Lang) =>
  tr(`Nibud: ${HOUSEHOLD_NL[household]}, BAND`, lang).replace('BAND', tr(INCOME_BAND_NL[band], lang));
// Sheet/BudgetEdit's meta ("Nibud € 420 · jouw mediaan € 540"); "—" where either is unknown.
export const nibudAndMedian = (nibud: string, median: string, lang?: Lang) => tr(`Nibud ${nibud} · jouw mediaan ${median}`, lang);
// The mid-cycle leak alert (§5.22, phone spec §12.2 leak_summary): the prototype inbox's own two lines. The leak's
// name is translated apart (the receipt-kinds leak has a Dutch name) and put in the rule's place.
export const leakAlertTitle = (name: string, amount: string, lang?: Lang) => tr(`NAME: ${amount} deze periode`, lang).replace('NAME', tr(name, lang));
export const leakAlertBody = (count: number, median: string, lang?: Lang) => tr(`${count} keer, mediaan ${median}. Grootste lek.`, lang);

// ---- Phase 6a: alert and notification copy (kompas-ui-spec.md §10, §5.48; phone spec §12.3 tone rules) ----------
// Names the owner or a bank chose (a fixed cost, a merchant, a category label) are translated apart and put in
// the rule's place (NAME), so a Dutch category label reads in the app's language too.
const named = (sentence: string, name: string, lang?: Lang) => tr(sentence, lang).replace('NAME', tr(name, lang));
const WEEKDAY_NL = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'] as const;
export const weekdayOf = (iso: string, lang?: Lang) => tr(WEEKDAY_NL[new Date(`${iso}T12:00:00Z`).getUTCDay()], lang);
export const allowanceToday = (euros: string, lang?: Lang) => tr(`${euros} vandaag`, lang);
export const daysToPayday = (days: number, fixedCovered: boolean, lang?: Lang) =>
  tr(fixedCovered ? `Nog ${days} dagen tot salaris. Vaste lasten zijn gedekt.` : `Nog ${days} dagen tot salaris.`, lang);
export const commitmentOn = (label: string, amount: string, weekdayNl: string, lang?: Lang) => named(`NAME ${amount} op ${weekdayNl}`, label, lang).replace(weekdayNl, tr(weekdayNl, lang));
export const balanceAfterFixed = (amount: string, lang?: Lang) => tr(`Saldo na overige vaste lasten: ${amount}.`, lang);
export const commitmentAtRisk = (label: string, lang?: Lang) => named('NAME komt in de knel', label, lang);
export const shortOn = (weekdayNl: string, amount: string, lang?: Lang) => tr(`Op ${weekdayNl} kom je ${amount} tekort. Open Kompas voor opties.`, lang).replace(weekdayNl, tr(weekdayNl, lang));
export const setAsideFor = (amount: string, goal: string, lang?: Lang) => named(`Zet ${amount} apart voor NAME.`, goal, lang);
export const savingsExpectedAfter = (amount: string, goal: string, dayNl: string, lang?: Lang) => named(`${amount} naar NAME verwacht na ${dayNl}.`, goal, lang);
export const incomeExpectedOn = (amount: string, day: number, lang?: Lang) => tr(`${amount} verwacht op de ${day}e.`, lang);
export const aheadOfPace = (label: string, lang?: Lang) => named('NAME loopt voor op schema', label, lang);
export const overBudget = (label: string, lang?: Lang) => named('NAME boven budget', label, lang);
export const spentOf = (spent: string, limit: string, lang?: Lang) => tr(`${spent} van ${limit} uitgegeven.`, lang);
export const newFixedCost = (label: string, amount: string, lang?: Lang) => named(`Nieuwe vaste last gevonden: NAME ${amount}`, label, lang);
export const seenTimesLast = (times: number, dayNl: string, lang?: Lang) => tr(`Gezien ${times}×, laatste ${dayNl}. Bevestig in Plan.`, lang);
export const notSeen = (label: string, amount: string, lang?: Lang) => named(`NAME ${amount} niet gezien`, label, lang);
export const expectedOnDay = (dayNl: string, lang?: Lang) => tr(`Verwacht op ${dayNl}.`, lang);
export const amountAt = (label: string, amount: string, lang?: Lang) => named(`NAME ${amount}`, label, lang);
export const twiceYourMedian = (median: string, lang?: Lang) => tr(`Meer dan twee keer je mediaan hier (${median}).`, lang);
export const largeExpense = (label: string, amount: string, lang?: Lang) => named(`Grote uitgave: NAME ${amount}`, label, lang);
export const wishDecideNow = (label: string, amount: string, lang?: Lang) => named(`NAME ${amount} — beslis nu`, label, lang);
export const fitsDailyBudget = (euros: string, fits: boolean, lang?: Lang) => tr(fits ? `Past nu binnen je dagbudget (${euros}).` : `Past nu niet binnen je dagbudget (${euros}).`, lang);
export const reviewTodo = (minutes: number, todo: number, lang?: Lang) => tr(`${minutes} minuten. ${todo} transacties om in te delen.`, lang);
const CONTRACT_KIND_NL: Record<string, string> = { energie: 'Energiecontract', zorg: 'Zorgverzekering', telefoon: 'Telefoonabonnement', internet: 'Internetabonnement', verzekering: 'Verzekering' };
export const contractEndsOn = (kind: string, label: string, dayNl: string, lang?: Lang) => named(`NAME loopt af op ${dayNl}`, CONTRACT_KIND_NL[kind] ?? label, lang);
export const noticeUntilCompare = (dayNl: string, lang?: Lang) => tr(`Opzegtermijn tot ${dayNl}. Vergelijk aanbieders.`, lang);
export const liabilityOn = (label: string, amount: string, dayNl: string, lang?: Lang) => named(`NAME ${amount} op ${dayNl}`, label, lang);
export const balanceShortForInstalment = (lang?: Lang) => tr('Je saldo na vaste lasten dekt deze termijn niet.', lang);
export const upcomingNotCovered = (label: string, days: number, lang?: Lang) => named(`NAME over ${days} dagen, niet gedekt`, label, lang);
export const amountExpected = (amount: string, lang?: Lang) => tr(`${amount} verwacht.`, lang);
export const bankExpiresIn = (days: number, lang?: Lang) => tr(`Bankkoppeling verloopt over ${days} dagen`, lang);
export const receiptToCheck = (merchant: string, lang?: Lang) => named('Bon van NAME te controleren', merchant, lang);
export const sourceFailing = (source: string, lang?: Lang) => named('NAME haalt geen bonnen op', source, lang);
export const cycleClosed = (from: string, to: string, lang?: Lang) => tr(`Periode ${from} – ${to} afgesloten`, lang);
export const cycleTotals = (income: string, spent: string, saved: string, lang?: Lang) => tr(`Inkomen ${income}, uitgegeven ${spent}, gespaard ${saved}.`, lang);
export const notUpdatedDays = (days: number, lang?: Lang) => tr(`Kompas is ${days} dagen niet bijgewerkt`, lang);


// Phase 6c inbox rows (4-insights-settings.html "Eerder"): any shop and amount through the anchored rules in
// 9-i18n.html/8-ar.html; amounts already formatted (formatCents).
export const purchaseNotSeen = (merchant: string, amount: string, lang?: Lang) => tr(`${merchant} ${amount} niet gezien op je bankrekening`, lang);
export const amountChanged = (label: string, from: string, to: string, lang?: Lang) => tr(`${label}: ${from} → ${to}`, lang);
export const refundedAmount = (merchant: string, amount: string, lang?: Lang) => tr(`${merchant}: ${amount} teruggestort`, lang);
// Te doen alerts (spec §4.5, 4-insights-settings.html hidden inbox rows): the task's title and the sender's name
// go in verbatim (see `verbatim`); the time keeps Latin digits and the Arabic rule isolates it. `dayNl` is a Dutch "dinsdag 13 okt".
export const appointmentTomorrow = (title: string, time: string, lang: Lang) => verbatim(`Afspraak morgen: WAARDE om ${time}`, title, lang);
export const appointmentOn = (dayNl: string, title: string, time: string, lang: Lang) => verbatim(`Afspraak op ${dayNl}: WAARDE om ${time}`, title, lang);
// An appointment known by its day only (review B5): the same sentences without a time.
export const appointmentTomorrowDay = (title: string, lang: Lang) => verbatim('Afspraak morgen: WAARDE', title, lang);
export const appointmentOnDay = (dayNl: string, title: string, lang: Lang) => verbatim(`Afspraak op ${dayNl}: WAARDE`, title, lang);
export const todoToday = (title: string, lang: Lang) => verbatim('Vandaag regelen: WAARDE', title, lang);
export const fromMailOf = (sender: string, lang: Lang) => verbatim('Uit een mail van WAARDE.', sender, lang);
// Te doen screen and task sheet (spec §5, 4b-extra-screens.html Screen/Todo, 5b-extra-sheets.html Sheet/Task).
// `dayNl` is "vandaag", "morgen" or a Dutch "17 sep"; the time (or "10:30 – 11:00") keeps Latin digits and sits in
// an LTR isolate in Arabic. The meta line joins the sender's name, the day and the place; names and places are
// shown as read from the mail and never go through tr().
const ltrIsolate = (s: string, lang: Lang) => (lang === 'ar' ? `\u2066${s}\u2069` : s);
export const taskWhen = (dayNl: string, time: string, lang: Lang) => `${tr(dayNl, lang)} ${ltrIsolate(time, lang)}`;
export const taskDue = (dayNl: string, lang: Lang) => tr(`uiterlijk ${dayNl}`, lang);
/** An appointment known by its day only (review B5): "op 14 okt", or just "vandaag" / "morgen". */
export const taskOn = (dayNl: string, lang: Lang) => tr(dayNl === 'vandaag' || dayNl === 'morgen' ? dayNl : `op ${dayNl}`, lang);
/** The sheet's "Wanneer" of such an appointment: the day alone ("14 okt", "morgen"). */
export const taskDay = (dayNl: string, lang: Lang) => tr(dayNl, lang);
export const taskMeta = (parts: (string | null | undefined)[]) => parts.filter((p): p is string => !!p).join(' · ');
export const tasksDone = (n: number, lang?: Lang) => tr(`Gedaan (${n})`, lang);
// Task 8b: the Inbox's pay-later question names the payee as the bank wrote it (verbatim, never translated).
export const isPayLater = (payee: string, lang: Lang) => verbatim('Is WAARDE een dienst voor achteraf betalen?', payee, lang);
/** `dayNl` is a Dutch day label ("2 sep"); the rule translates the month. */
export const settledAgainst = (dayNl: string, lang?: Lang) => tr(`Verrekend met de aankoop van ${dayNl}.`, lang);

// Phase 7: the store login screen's header ("Log in bij Jumbo; daarna keer je vanzelf terug.") for any store.
export const loginAt = (store: string, lang?: Lang) => named('Log in bij NAME; daarna keer je vanzelf terug.', store, lang);

// Phase 7 Settings → Bonnen: a store's last sync ("13:58" today, else "5 sep"; "—" before the first) and its
// receipts this period; mail's orders this period; the toast after a store login.
export const lastSyncReceipts = (whenNl: string, n: number, lang?: Lang) => tr(`laatste sync ${whenNl} · ${n} ${plural(n, 'bon', 'bonnen')}`, lang);
export const mailOrders = (n: number, lang?: Lang) => tr(`bestellingen van goedgekeurde afzenders · ${n} deze periode`, lang);
export const storeConnected = (store: string, lang?: Lang) => named('NAME gekoppeld', store, lang);

// Sheet/PurchaseAssign's meta ("Klarna-betaling van € 103,00 gezien op 5 aug. Bij welke aankoop hoort die?"): any
// provider, amount (formatted) and Dutch day label.
export const paymentSeenFor = (provider: string, amount: string, dayNl: string, lang?: Lang) => tr(`${provider}-betaling van ${amount} gezien op ${dayNl}. Bij welke aankoop hoort die?`, lang);
