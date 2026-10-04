import { and, asc, gt, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { products, receiptItems } from '@/data/schema';
import { generate } from '@/integrations/model';
import { modelReady } from '@/integrations/ai/route';
import { buildProductNameMessages, PRODUCT_NAMES_PROMPT, ProductNameRow, ProductNamesSchema } from '@/integrations/llm/prompts/productNames';
import { NEW_PRODUCT } from './productQuestions';
import { log } from '@/lib/log';

const BATCH = 50;
const MAX_BATCHES = 3; // per call: the rest waits for the next sync, so a huge catalogue never holds the step

/** Products with no English/Arabic name get one, 50 per request and at most 3 requests per call, on the itemKinds model; returns how many were named. */
export async function translateProducts(db: Db, opts: { fetchImpl?: typeof fetch } = {}): Promise<number> {
  if (!(await modelReady(db, 'itemKinds'))) return 0;
  let named = 0;
  let lastId = 0; // products go by id, so one the model skipped or mangled is not asked again in this run and never blocks the rest
  for (let b = 0; b < MAX_BATCHES; b++) {
    const todo = await db.select({ id: products.id, canonical: products.canonicalName }).from(products)
      .where(and(isNull(products.nameEn), ne(products.canonicalName, NEW_PRODUCT), gt(products.id, lastId)))
      .orderBy(asc(products.id)).limit(BATCH);
    if (!todo.length) return named;
    lastId = todo[todo.length - 1].id;
    // One printed line per product of the batch: the first one.
    const lines = await db.select({ productId: receiptItems.productId, name: receiptItems.name }).from(receiptItems)
      .where(inArray(receiptItems.id, db.select({ id: sql<number>`min(${receiptItems.id})` }).from(receiptItems).where(inArray(receiptItems.productId, todo.map((p) => p.id))).groupBy(receiptItems.productId)));
    const printed = new Map(lines.map((l) => [l.productId, l.name]));
    let rows;
    try {
      rows = (await generate(db, { task: 'itemKinds', promptVersion: PRODUCT_NAMES_PROMPT.version, messages: buildProductNameMessages(todo.map((p) => ({ id: p.id, canonical: p.canonical, printed: printed.get(p.id) ?? p.canonical }))), output: { json: ProductNamesSchema }, maxTokens: 60 * todo.length + 200 }, { fetchImpl: opts.fetchImpl })).data;
    } catch (e) {
      log.warn('productNames failed', String(e).slice(0, 120));
      return named;
    }
    const asked = new Set(todo.map((p) => p.id));
    const good: [number, string, string][] = [];
    for (const raw of rows) {
      const r = ProductNameRow.safeParse(raw);
      if (!r.success || !asked.delete(r.data.id)) continue; // a bad row, an unknown id or a repeat: the others still count
      good.push([r.data.id, r.data.name_en, r.data.name_ar]);
    }
    // One statement per batch (the postProcess pattern), not one write per product.
    if (good.length) await db.run(sql`UPDATE products SET name_en = json_extract(j.value, '$[1]'), name_ar = json_extract(j.value, '$[2]')
      FROM json_each(${JSON.stringify(good)}) j WHERE products.id = json_extract(j.value, '$[0]')`);
    named += good.length;
  }
  return named;
}
