import { and, desc, eq, gte, isNull, ne, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { translationStore } from '@/data/repos/textTranslations';
import { commitments, receiptItems, receipts, tasks, transactions } from '@/data/schema';
import { incomingMode, repolishFlagged, translateConfig, translateTexts, usableKey, type FlowItem, type Target } from '@/integrations/translate';
import { addDays, amsterdamDay } from '@/lib/dates';
import { agendaItems } from './agendaText';
import { bankItem } from './bankText';
import { lineItem } from './lineText';

// After a sync: the texts that came in lately, in the app language. appSync starts it when the run is over and waits for
// nothing here. Without a saved Google key it does not even read the database. It looks back `stepDays` days, the newest
// first; an older text is translated when a page shows it. It offers texts only: what may leave the phone, and to whom, is
// decided in integrations/translate.
//   - A bank row is done when it says under which masked text its translation stands (`text_source`; '' when there is nothing
//     to translate). A payment to a person is not offered, unless it is a fixed cost of the owner's making (bankText.ts).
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

interface BankRows {
  /** What goes to the flow. */
  open: { id: number; item: FlowItem }[];
  /** By row what is remembered of it: '' for one of which nothing is translated. */
  sources: Record<number, string>;
}
/** The rows nobody has looked at yet. */
async function bankRows(db: Db, since: string): Promise<BankRows> {
  // A row without a merchant key waits (bankText.ts): it is looked at once it is read.
  const rows = await db.select({ id: transactions.id, descriptionRaw: transactions.descriptionRaw, source: transactions.source, counterpartyName: transactions.counterpartyName, counterpartyIban: transactions.counterpartyIban, merchantKey: transactions.merchantKey, commitmentId: transactions.commitmentId, commitmentDetected: commitments.detectedJson })
    .from(transactions).leftJoin(commitments, eq(commitments.id, transactions.commitmentId)).where(and(isNull(transactions.textSource), gte(transactions.bookingDate, since), ne(transactions.merchantKey, '')))
    .orderBy(desc(transactions.bookingDate), desc(transactions.id)).limit(ROWS);
  const open: BankRows['open'] = [];
  const sources: BankRows['sources'] = {};
  for (const r of rows) {
    const item = bankItem(r);
    if (item) open.push({ id: r.id, item });
    else sources[r.id] = '';
  }
  return { open, sources };
}

/** The lines of the receipts of these days that may be offered (lineText.ts). In the Dutch app only those of an order mail. */
async function lines(db: Db, since: string, lang: Target): Promise<FlowItem[]> {
  const rows = await db.select({ raw: receiptItems.name, source: receipts.source, productId: receiptItems.productId, totalCents: receiptItems.lineTotalCents, typed: sql<number>`exists (select 1 from receipt_items mine where mine.receipt_id = ${receipts.id} and mine.kind_source = 'manual')` })
    .from(receipts).innerJoin(receiptItems, eq(receiptItems.receiptId, receipts.id))
    .where(and(gte(receipts.purchasedAt, since), isNull(receipts.ownerEditedAt), isNull(receiptItems.productId), lang === 'nl' ? eq(receipts.source, 'mail') : undefined))
    .orderBy(desc(receipts.purchasedAt), receiptItems.id);
  return rows.map((r) => lineItem({ ...r, typed: !!r.typed })).filter((i): i is FlowItem => !!i);
}

/** Title and summary of what a mail put in the agenda: open, and as the mail said it. A partner's item is a typed one here. */
async function agenda(db: Db): Promise<FlowItem[]> {
  const rows = await db.select({ source: tasks.source, status: tasks.status, title: tasks.title, summary: tasks.summary }).from(tasks)
    .where(and(eq(tasks.status, 'open'), eq(tasks.source, 'mail'), eq(tasks.ownerEdited, 0), ne(tasks.title, '')));
  return rows.flatMap((r) => agendaItems({ ...r, ownerEdited: false }));
}
