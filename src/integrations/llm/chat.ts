import type { Db } from '@/data/db';
import { appendMessage, currentThreadId, listMessages, type ChatMessageRow } from '@/data/repos/chat';
import { t, tr } from '@/i18n';
import { log } from '@/lib/log';
import type { Lang } from '@/state/session';
import { complete } from './openaiCompatible';
import { CHAT_PROMPT_VERSION, systemPrompt } from './prompts/chat';
import { registry, runTool, toolSpecs, type ToolCtx } from './tools';
import { routeChat } from './chatRouting';
import './tools/read';
import './tools/write';
import type { ChatMessage, ToolCall } from './types';

// Phase 8 Task 4 (phone spec §13.3): the on-device tool loop. The model asks for tools, the device runs them
// against SQLite and sends back only the minimised JSON; at most six rounds; a write waits for the owner.
export type ChatEvent =
  | { type: 'tool_call'; name: string; label: string }
  | { type: 'confirm'; name: string; args: unknown; resolve: (ok: boolean) => void }
  | { type: 'wrote'; name: string }
  | { type: 'text'; content: string }
  | { type: 'error'; message: string };
export type ChatLlm = (messages: ChatMessage[], tools: unknown[]) => Promise<{ content: string | null; toolCalls?: ToolCall[] }>;

const HISTORY = 20;
export const MAX_ROUNDS = 6;

/** The default model call: the owner's configured chat provider. */
export const chatLlm = (db: Db): ChatLlm => async (messages, tools) => {
  const r = await complete<string>(db, 'chat', messages, { tools, promptVersion: CHAT_PROMPT_VERSION });
  return { content: r.data, toolCalls: r.toolCalls };
};

export async function runChat(db: Db, question: string, opts: { ctx: ToolCtx; onEvent: (e: ChatEvent) => void; maxRounds?: number; llm?: ChatLlm; classifierFetch?: typeof fetch }): Promise<string> {
  const { ctx, onEvent } = opts;
  const llm = opts.llm ?? chatLlm(db);
  const threadId = await currentThreadId(db, ctx.now);
  const earlier = answeredTurns(await listMessages(db, threadId));
  await appendMessage(db, { threadId, role: 'user', content: question }, ctx.now);
  const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt(ctx.lang) }, ...earlier.slice(-HISTORY), { role: 'user', content: question }];
  const tools = toolSpecs().map((s) => ({ type: 'function', function: s }));
  // M9 (Jev everywhere): with a TypeSafe key, the read tools the question clearly needs run before the first model
  // call, as if the model had asked for them (shown and kept like any tool call). Never a write.
  const prefetch = (await routeChat(db, question, { classifierFetch: opts.classifierFetch })).filter((p) => !registry.get(p.name)?.write);
  if (prefetch.length) {
    const calls = prefetch.map((p, i) => ({ id: `prefetch_${i + 1}`, name: p.name, arguments: p.arguments }));
    messages.push({ role: 'assistant', content: '', tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } })) });
    for (const call of calls) {
      onEvent({ type: 'tool_call', name: call.name, label: toolLabel(call.name, ctx.lang) });
      await appendMessage(db, { threadId, role: 'tool_call', content: call.arguments, toolName: call.name }, ctx.now);
      const r = await runTool(call.name, call.arguments, ctx);
      const result = r.ok ? r.json : JSON.stringify(r);
      await appendMessage(db, { threadId, role: 'tool_result', content: result, toolName: call.name }, ctx.now);
      messages.push({ role: 'tool', tool_call_id: call.id, content: result });
    }
  }
  for (let round = 0; round < (opts.maxRounds ?? MAX_ROUNDS); round++) {
    const res = await llm(messages, tools);
    if (!res.toolCalls?.length) {
      const text = res.content ?? '';
      await appendMessage(db, { threadId, role: 'assistant', content: text }, ctx.now);
      onEvent({ type: 'text', content: text });
      return text;
    }
    messages.push({ role: 'assistant', content: res.content ?? '', tool_calls: res.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } })) });
    for (const call of res.toolCalls) {
      onEvent({ type: 'tool_call', name: call.name, label: toolLabel(call.name, ctx.lang) });
      await appendMessage(db, { threadId, role: 'tool_call', content: call.arguments, toolName: call.name }, ctx.now);
      const result = await runCall(call, ctx, onEvent);
      await appendMessage(db, { threadId, role: 'tool_result', content: result, toolName: call.name }, ctx.now);
      messages.push({ role: 'tool', tool_call_id: call.id, content: result });
    }
  }
  log.warn('chat: too many tool rounds');
  onEvent({ type: 'error', message: tr('Too many steps needed. Ask a smaller question.', ctx.lang) });
  return '';
}

/** Earlier questions with their answers; a question the provider never answered is left out. */
function answeredTurns(rows: ChatMessageRow[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  rows.forEach((m, i) => {
    if (m.role === 'assistant') out.push({ role: 'assistant', content: m.content });
    else if (m.role === 'user' && rows.slice(i + 1).find((n) => n.role === 'user' || n.role === 'assistant')?.role === 'assistant') out.push({ role: 'user', content: m.content });
  });
  return out;
}

async function runCall(call: ToolCall, ctx: ToolCtx, onEvent: (e: ChatEvent) => void): Promise<string> {
  const def = registry.get(call.name);
  if (def?.write) {
    let args: unknown = {};
    try {
      args = JSON.parse(call.arguments || '{}');
    } catch {
      return JSON.stringify({ ok: false, error: 'invalid arguments: not JSON' });
    }
    const ok = await new Promise<boolean>((resolve) => onEvent({ type: 'confirm', name: call.name, args, resolve }));
    if (!ok) return JSON.stringify({ ok: false, error: 'declined by the owner' });
  }
  const r = await runTool(call.name, call.arguments, ctx);
  if (r.ok && def?.write) onEvent({ type: 'wrote', name: call.name });
  return r.ok ? r.json : JSON.stringify(r);
}

// The noun each tool shows in the "opgezocht: …" source line (string ids from the prototype dictionaries).
const NOUNS: Record<string, string> = {
  get_cycle_summary: 'period-overview', query_transactions: 'transactions', get_category_history: 'category-history', get_receipt_items: 'receipt-lines',
  get_grocery_breakdown: 'receipts-this-period', get_commitments: 'fixed-costs', get_upcoming: 'what-is-coming', get_goals: 'goals',
  get_recurring_candidates: 'recurring-payments', check_purchase: 'purchase-check', get_reference_budgets: 'nibud-reference', get_leaks: 'leaks',
  get_liabilities: 'outstanding', get_contracts: 'contracts', get_calendar: 'calendar', get_spend_tree: 'spend-tree', get_ranked: 'biggest-spends',
  compare_cycles: 'compare-periods', get_movers: 'movers', get_patterns: 'patterns', get_receipt_coverage: 'receipt-coverage', get_health_score: 'health',
  simulate_plan: 'simulation', get_plan_proposal: 'proposal', add_to_wishlist: 'wishlist', log_cash: 'cash', acknowledge_alert: 'notifications',
  store_spend: 'shops',
};
// Mid-sentence nouns start lower case, except a name (Nibud).
const KEEP_CASE = new Set(['nibud-reference']);

export function toolLabel(name: string, lang: Lang): string {
  const id = NOUNS[name];
  if (!id) return name;
  const s = t(id, lang);
  return KEEP_CASE.has(id) ? s : s.charAt(0).toLocaleLowerCase(lang) + s.slice(1);
}

/** "opgezocht: periodeoverzicht, stijgers" — each tool once, in the order asked. */
export function lookedUp(names: string[], lang: Lang): string {
  const labels = [...new Set(names)].map((n) => toolLabel(n, lang));
  return labels.length ? `${t('looked-up', lang)}: ${labels.join(lang === 'ar' ? '، ' : ', ')}` : '';
}
