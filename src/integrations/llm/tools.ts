import { z, type ZodTypeAny } from 'zod';
import type { Db } from '@/data/db';
import type { Lang } from '@/state/session';
import { cycleFor, type Cycle } from '@/engine/cycle';
import { addDays } from '@/lib/dateMath';
import { safeErr } from '@/lib/log';
import type { ModelTool } from '@/integrations/model/types';
import type { Codes } from './people';

// Phase 8 (phone spec §13, build spec §27.7): the tools chat may call. Each one validates its arguments with zod,
// reads through repos/engine only (numbers never come from the model), and every result passes the minimisation
// guard (§4.2) before it leaves the device, with `as_of` and the cycle it describes.
/** `salaryDates` snaps the cycle to the salary's real dates, as Today does (listSalaryDates). `codes` stand in a result for the names of people (people.ts): chat sets them. */
export interface ToolCtx { db: Db; now: Date; payday: number | null; lang: Lang; salaryDates?: string[]; codes?: Codes }
export interface ToolDef<I extends ZodTypeAny, O> { name: string; description: string; input: I; write?: boolean; run(args: z.infer<I>, ctx: ToolCtx): Promise<O> }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const registry = new Map<string, ToolDef<any, any>>();
export function defineTool<I extends ZodTypeAny, O>(d: ToolDef<I, O>): ToolDef<I, O> {
  registry.set(d.name, d);
  return d;
}
/** Every registered tool in the model layer's neutral form (its zod input as a JSON schema). */
export function toolSpecs(): ModelTool[] {
  return [...registry.values()].map((d) => {
    const { $schema: _s, ...parameters } = z.toJSONSchema(d.input) as Record<string, unknown>;
    return { name: d.name, description: d.description, parameters };
  });
}

const FORBIDDEN = new Set(['iban', 'counterpartyIban', 'counterpartyName', 'descriptionRaw', 'accountHolder', 'counterparty_iban', 'counterparty_name', 'description_raw', 'account_holder']);
const IBAN = /\b[A-Z]{2}\d{2}[A-Z0-9]{4}\d{7}[A-Z0-9]{0,16}\b/;
export const MAX_ROWS = 200;

/** Throws when a result would carry an IBAN, a raw bank field, or more than 200 rows. */
export function assertMinimised(v: unknown, path = '$'): void {
  if (Array.isArray(v)) {
    if (v.length > MAX_ROWS) throw new Error(`${path}: more than ${MAX_ROWS} rows`);
    v.forEach((x, i) => assertMinimised(x, `${path}[${i}]`));
    return;
  }
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (FORBIDDEN.has(k)) throw new Error(`${path}.${k}: forbidden key`);
      assertMinimised(x, `${path}.${k}`);
    }
    return;
  }
  if (typeof v === 'string' && IBAN.test(v.replace(/\s/g, ''))) throw new Error(`${path}: IBAN in value`);
}

/** Offset 0 = the current cycle, -1 = the one before. */
export function cycleAt(ctx: ToolCtx, offset: number): Cycle {
  let c = cycleFor(ctx.payday, ctx.now, ctx.salaryDates);
  for (let i = 0; i > offset; i--) c = cycleFor(ctx.payday, new Date(`${addDays(c.start, -1)}T12:00:00Z`), ctx.salaryDates);
  return c;
}
export function envelope<T extends object>(ctx: ToolCtx, cycleOffset: number, data: T): T & { as_of: string; cycle: { start: string; end: string } } {
  const c = cycleAt(ctx, cycleOffset);
  return { ...data, as_of: ctx.now.toISOString(), cycle: { start: c.start, end: c.end } };
}

export async function runTool(name: string, rawArgs: string, ctx: ToolCtx): Promise<{ ok: true; json: string } | { ok: false; error: string }> {
  const def = registry.get(name);
  if (!def) return { ok: false, error: `unknown tool ${name}` };
  const hide = (error: string) => (ctx.codes ? ctx.codes.hide(error) : error).slice(0, 200);
  let args: unknown;
  try {
    args = def.input.parse(JSON.parse(rawArgs || '{}'));
  } catch (e) {
    return { ok: false, error: `invalid arguments: ${hide(String(e))}` };
  }
  try {
    const out = await def.run(args, ctx);
    assertMinimised(out);
    return { ok: true, json: JSON.stringify(ctx.codes ? ctx.codes.hideIn(out) : out) };
  } catch (e) {
    return { ok: false, error: hide(safeErr(e)) }; // never the values of a statement that failed
  }
}
