import { and, desc, eq, gte, isNull, ne, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { translationStore } from '@/data/repos/textTranslations';
import { receiptItems, receipts, tasks, transactions } from '@/data/schema';
import { incomingMode, repolishFlagged, translateConfig, translateTexts, usableKey, type FlowItem, type Target } from '@/integrations/translate';
import { addDays, amsterdamDay } from '@/lib/dates';
import { isBusinessName, rawName } from '@/normalise/merchant';
import { bankFreeText } from './bankText';

// After a sync: the texts that came in lately, in the app language. appSync starts it when the run is over and waits for
// nothing here. Without a saved Google key it does not even read the database. It looks back `stepDays` days, the newest
// first; an older text is translated when a page shows it. It offers texts only: what may leave the phone, and to whom, is
// decided in integrations/translate.
//   - A bank row is done when it says under which masked text its translation stands (`text_source`; '' when there is nothing
//     to translate). A payment to a person is not offered, unless it is a fixed cost (P-2, S-20).
//   - Of receipt lines and agenda items nothing is remembered: the stored translations say what is new.

/** How many bank rows one run takes. */
const ROWS = 200;

export async function translateIncoming(db: Db, o: { now: Date; lang: Target; fetchImpl?: typeof fetch }): Promise<{ stored: number }> {
  if (!(await usableKey(db)) || (await incomingMode(db)) === 'original') return { stored: 0 };
  const { maxBatchesPerSync, stepBudgetMs, stepDays } = translateConfig();
  const store = translationStore(db);
  const since = addDays(amsterdamDay(o.now), -stepDays);
  const run = { store, target: o.lang, now: o.now, until: Date.now() + stepBudgetMs, fetchImpl: o.fetchImpl };

  // The Dutch app shows a Dutch bank or shop line as it is (P-5): the rows wait for another language.
  const { open, sources }: BankRows = o.lang === 'nl' ? { open: [], sources: {} } : await bankRows(db, since);
  const items = [...open.map((x) => x.item), ...await fresh(store, o.lang, [...await lines(db, since, o.lang), ...await agenda(db)])];
  const r = items.length ? await translateTexts(db, items, { ...run, maxBatches: maxBatchesPerSync }) : null;
  open.forEach(({ id }, i) => { const source = r?.done[i]; if (source != null) sources[id] = source; });
  if (Object.keys(sources).length) await db.run(sql`update transactions set text_source = j.value from json_each(${JSON.stringify(sources)}) j where transactions.id = cast(j.key as integer)`);
  // What is still doubted, and what another model left. Not when nobody can be reached.
  const improved = r?.stop === 'network' ? 0 : await repolishFlagged(db, run);
  return { stored: (r?.stored ?? 0) + improved };
}

type Store = ReturnType<typeof translationStore>;
/** Without the texts that are stored just as they came: most have nothing that is held back, and need no masking to be found. */
async function fresh(store: Store, lang: Target, items: FlowItem[]): Promise<FlowItem[]> {
  const known = new Set<FlowItem>();
  for (const kind of new Set(items.map((i) => i.kind))) {
    const mine = items.filter((i) => i.kind === kind);
    const rows = await store.get(kind, mine.map((i) => i.raw), lang);
    for (const i of mine) if (rows.has(i.raw) && rows.get(i.raw)!.checked !== 'left') known.add(i);
  }
  return items.filter((i) => !known.has(i));
}

/** A request for money, whoever's account it goes through. */
const REQUEST = /\b(?:tikkie|betaalverzoek|payment request)\b/i;
/** Legal forms that are a name as well: "J. van As", "Ab de Vries", "Maria de Sá". */
const NAMES_TOO = /^(?:ab|as|sa|se|ag)$/;
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f.]/g, '').toLowerCase();
/**
 * Whether a payment is surely one with a company: its name ends in a legal form, or says what it is. Stricter than what the
 * app asks before it sends a payee's name (`maySendName`): initials ("Hr B.V. Jansen") and surnames read as a form there, and
 * a text about a person is worse than their name.
 */
function company(name: string | null): boolean {
  const words = (name ?? '').replace(/\s(?:via|inz\.?|inzake|namens|t\/a|h\/o)\s.*$/i, '').split(/[\s,;:()·]+/).filter(Boolean);
  if (words.some((w) => /^(?:stichting|vereniging|cooperatie)$/.test(plain(w)))) return true;
  const last = words[words.length - 1];
  return words.length > 1 && isBusinessName(last) && !NAMES_TOO.test(plain(last));
}

interface BankRows {
  /** What goes to the flow. */
  open: { id: number; item: FlowItem }[];
  /** By row what is remembered of it: '' for one of which nothing is translated. */
  sources: Record<number, string>;
}
/** The rows nobody has looked at yet. */
async function bankRows(db: Db, since: string): Promise<BankRows> {
  // A row without a merchant key is not read yet (post-processing failed): nobody knows whom it is with.
  const rows = await db.select({ id: transactions.id, text: transactions.descriptionRaw, source: transactions.source, party: transactions.counterpartyName, iban: transactions.counterpartyIban, fixedCost: transactions.commitmentId })
    .from(transactions).where(and(isNull(transactions.textSource), gte(transactions.bookingDate, since), ne(transactions.merchantKey, '')))
    .orderBy(desc(transactions.bookingDate), desc(transactions.id)).limit(ROWS);
  const open: BankRows['open'] = [];
  const sources: BankRows['sources'] = {};
  for (const r of rows) {
    const raw = r.source === 'manual' ? '' : bankFreeText(r.text);
    const name = rawName({ counterpartyIban: r.iban, counterpartyName: r.party, descriptionRaw: r.text, ownIbans: [] });
    const person = REQUEST.test(r.text) || !company(name);
    if (!raw || (person && r.fixedCost === null)) sources[r.id] = '';
    else open.push({ id: r.id, item: { kind: 'tx_text', raw, known: [r.party, name].filter((n): n is string => !!n), person } });
  }
  return { open, sources };
}

/**
 * The lines of the receipts of these days that have no product (a product has a name in each language). Not a discount, and not
 * a receipt the owner changed: its lines may be typed. In the Dutch app only those of an order mail.
 */
async function lines(db: Db, since: string, lang: Target): Promise<FlowItem[]> {
  const rows = await db.select({ raw: receiptItems.name, source: receipts.source }).from(receipts).innerJoin(receiptItems, eq(receiptItems.receiptId, receipts.id))
    .where(and(gte(receipts.purchasedAt, since), isNull(receipts.ownerEditedAt), isNull(receiptItems.productId), gte(receiptItems.lineTotalCents, 0), lang === 'nl' ? eq(receipts.source, 'mail') : undefined))
    .orderBy(desc(receipts.purchasedAt), receiptItems.id);
  return rows.map(({ raw, source }): FlowItem => ({ kind: source === 'mail' ? 'order_line' : 'receipt_line', raw, known: [] }));
}

/** Title and summary of what a mail put in the agenda: open, and as the mail said it. A partner's item is a typed one here. */
async function agenda(db: Db): Promise<FlowItem[]> {
  const rows = await db.select({ title: tasks.title, summary: tasks.summary }).from(tasks)
    .where(and(eq(tasks.status, 'open'), eq(tasks.source, 'mail'), eq(tasks.ownerEdited, 0), ne(tasks.title, '')));
  return rows.flatMap((r) => [r.title, r.summary].filter((t): t is string => !!t).map((raw): FlowItem => ({ kind: 'agenda_text', raw, known: [] })));
}
