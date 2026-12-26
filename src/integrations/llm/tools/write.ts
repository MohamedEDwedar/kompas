import { z } from 'zod';
import { acknowledge, alertExists } from '@/data/repos/alerts';
import { loadAffordFacts } from '@/data/repos/afford';
import { addCashLog, sameCashLogId } from '@/data/repos/cashLog';
import { listCategories } from '@/data/repos/transactions';
import { addWish, recentWishId } from '@/data/repos/wishlist';
import { affordAnswer, affordView } from '@/engine/afford';
import { defineTool } from '../tools';

// Phase 8 Task 3 (phone spec §13.3): the only writes chat may make. The loop asks the owner before each one
// (`write: true`), and each is idempotent, so a model that repeats a call does not double the effect.
defineTool({
  name: 'add_to_wishlist',
  description: 'Park a wish on the wishlist (cooling-off before buying). label 1–80 characters, amount_cents integer cents > 0. Asks the owner first. Returns { done, id }.',
  input: z.object({ label: z.string().trim().min(1).max(80), amount_cents: z.number().int().positive() }).strip(),
  write: true,
  run: async (a, ctx) => {
    const wish = { label: a.label, amountCents: a.amount_cents };
    const again = await recentWishId(ctx.db, wish.label, wish.amountCents, ctx.now);
    if (again != null) return { done: true, id: again };
    // The answer says when it comes up, as on the sheet (P-19, C-64).
    const v = affordView(await loadAffordFacts(ctx.db, ctx.now), null);
    const r = v.ready ? affordAnswer(v, { yourCents: wish.amountCents, fullCents: wish.amountCents }) : null;
    return { done: true, id: await addWish(ctx.db, { ...wish, from: v.ready && r ? { answer: r.answer, fitsOn: r.fitsOn, day: v.day } : undefined }, ctx.now) };
  },
});

defineTool({
  name: 'log_cash',
  description: 'Note a cash purchase made today: amount_cents integer cents > 0, a category key (e.g. koffie, boodschappen), optional note ≤ 120 characters. It counts as spend this cycle. Asks the owner first. Returns { done, id }.',
  input: z.object({ amount_cents: z.number().int().positive(), category: z.string(), note: z.string().trim().max(120).optional() }).strip(),
  write: true,
  run: async (a, ctx) => {
    const cat = (await listCategories(ctx.db)).find((c) => c.key === a.category);
    if (!cat) throw new Error(`unknown category ${a.category}; use a category key such as koffie`);
    const r = { amountCents: a.amount_cents, categoryId: cat.id, note: a.note || null };
    return { done: true, id: (await sameCashLogId(ctx.db, r, ctx.now)) ?? (await addCashLog(ctx.db, { ...r, source: 'chat' }, ctx.now)) };
  },
});

defineTool({
  name: 'acknowledge_alert',
  description: 'Mark one inbox alert as read by its id. Asks the owner first. Returns { done, id }.',
  input: z.object({ id: z.number().int().positive() }).strip(),
  write: true,
  run: async ({ id }, ctx) => {
    if (!(await alertExists(ctx.db, id))) throw new Error(`no alert ${id}`);
    await acknowledge(ctx.db, id, ctx.now);
    return { done: true, id };
  },
});
