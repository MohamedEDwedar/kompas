import { z } from 'zod';
import { acknowledge, alertExists } from '@/data/repos/alerts';
import { addCashLog, sameCashLogId } from '@/data/repos/cashLog';
import { listCategories } from '@/data/repos/transactions';
import { addWish, recentWishId } from '@/data/repos/wishlist';
import { defineTool } from '../tools';

// Phase 8 Task 3 (phone spec §13.3): the only writes chat may make. The loop asks the owner before each one
// (`write: true`), and each is idempotent, so a model that repeats a call does not double the effect.
defineTool({
  name: 'add_to_wishlist',
  description: 'Park a wish on the wishlist (cooling-off before buying). label 1–80 characters, amount_cents integer cents > 0. Asks the owner first. Returns { done, id }.',
  input: z.object({ label: z.string().trim().min(1).max(80), amount_cents: z.number().int().positive() }).strip(),
  write: true,
  run: async (a, ctx) => ({ done: true, id: (await recentWishId(ctx.db, a.label, a.amount_cents, ctx.now)) ?? (await addWish(ctx.db, { label: a.label, amountCents: a.amount_cents }, ctx.now)) }),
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
