import type { Db } from '@/data/db';
import { appendMessage, currentThreadId, listMessages, type ChatMessageRow } from '@/data/repos/chat';
import { t, tr } from '@/i18n';
import { NAME_WITHHELD } from '@/integrations/ai/classifyQuestions';
import { log } from '@/lib/log';
import { knownNames } from '@/services/people';
import type { Lang } from '@/state/session';
import { codesFor, NAME_FIELDS, type Codes } from './people';
import { CHAT_PROMPT_VERSION, systemPrompt } from './prompts/chat';
import { registry, runTool, toolSpecs, type ToolCtx } from './tools';
import { routeChat } from './chatRouting';
import './tools/read';
import './tools/write';
import { assistant, generate, system, toolResult, user, type ModelMessage, type ModelTool, type ModelToolCall } from '@/integrations/model';

// Phase 8 Task 4 (phone spec §13.3): the on-device tool loop. The model asks for tools, the device runs them
// against SQLite and sends back only the minimised JSON; at most six rounds; a write waits for the owner.
// The thread on the phone has the names of people; everything that is sent has codes in their place (people.ts).
export type ChatEvent =
  | { type: 'tool_call'; name: string; label: string }
  | { type: 'confirm'; name: string; args: unknown; resolve: (ok: boolean) => void }
  | { type: 'wrote'; name: string }
  | { type: 'text'; content: string }
  | { type: 'error'; message: string };
export type ChatLlm = (messages: ModelMessage[], tools: ModelTool[]) => Promise<{ content: string | null; toolCalls?: ModelToolCall[] }>;

const HISTORY = 20;
export const MAX_ROUNDS = 6;

/** The default model call: the owner's configured chat provider. */
export const chatLlm = (db: Db): ChatLlm => async (messages, tools) => {
  const r = await generate(db, { task: 'chat', promptVersion: CHAT_PROMPT_VERSION, messages, output: 'text', tools });
  return { content: r.text, toolCalls: r.toolCalls };
};

export async function runChat(db: Db, question: string, opts: { ctx: ToolCtx; onEvent: (e: ChatEvent) => void; maxRounds?: number; llm?: ChatLlm; classifierFetch?: typeof fetch }): Promise<string> {
  const { onEvent } = opts;
  const threadId = await currentThreadId(db, opts.ctx.now);
  const thread = await listMessages(db, threadId);
  const known = await knownNames(db);
  const codes = codesFor({ ...known, earlier: namesGiven(thread, new Set(known.people)) });
  const ctx: ToolCtx = { ...opts.ctx, codes };
  const llm = opts.llm ?? chatLlm(db);
  const earlier = answeredTurns(thread, codes);
  await appendMessage(db, { threadId, role: 'user', content: question }, ctx.now);
  const asked = codes.hide(question, true);
  const messages: ModelMessage[] = [system(systemPrompt(ctx.lang)), ...earlier.slice(-HISTORY), user(asked)];
  const tools = toolSpecs();
  // M9 (Jev everywhere): with a TypeSafe key, the read tools the question clearly needs run before the first model
  // call, as if the model had asked for them (shown and kept like any tool call). Never a write.
  const prefetch = (await routeChat(db, asked, { classifierFetch: opts.classifierFetch })).filter((p) => !registry.get(p.name)?.write);
  if (prefetch.length) {
    const calls = prefetch.map((p, i) => ({ id: `prefetch_${i + 1}`, name: p.name, arguments: p.arguments }));
    messages.push(assistant('', calls));
    for (const call of calls) {
      onEvent({ type: 'tool_call', name: call.name, label: toolLabel(call.name, ctx.lang) });
      await appendMessage(db, { threadId, role: 'tool_call', content: call.arguments, toolName: call.name }, ctx.now);
      const r = await runTool(call.name, call.arguments, ctx);
      const result = r.ok ? r.json : JSON.stringify(r);
      await appendMessage(db, { threadId, role: 'tool_result', content: named(result, codes), toolName: call.name }, ctx.now);
      messages.push(toolResult(call.id, call.name, result));
    }
  }
  for (let round = 0; round < (opts.maxRounds ?? MAX_ROUNDS); round++) {
    const res = await llm(messages, tools);
    if (!res.toolCalls?.length) {
      const text = codes.show(res.content ?? '');
      await appendMessage(db, { threadId, role: 'assistant', content: text }, ctx.now);
      onEvent({ type: 'text', content: text });
      return text;
    }
    messages.push(assistant(res.content ?? '', res.toolCalls));
    for (const call of res.toolCalls) {
      onEvent({ type: 'tool_call', name: call.name, label: toolLabel(call.name, ctx.lang) });
      const args = named(argsText(call), codes);
      await appendMessage(db, { threadId, role: 'tool_call', content: args, toolName: call.name }, ctx.now);
      const result = await runCall(call, ctx, codes, onEvent);
      await appendMessage(db, { threadId, role: 'tool_result', content: named(result, codes), toolName: call.name }, ctx.now);
      messages.push(toolResult(call.id, call.name, result));
    }
  }
  log.warn('chat: too many tool rounds');
  onEvent({ type: 'error', message: tr('Too many steps needed. Ask a smaller question.', ctx.lang) });
  return '';
}

/** The names of payments that the tools gave earlier today (KnownNames.earlier), also as the label of a fixed cost that is called as its payee. */
function namesGiven(rows: ChatMessageRow[], people: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const walk = (v: unknown, field: string): void => {
    if (typeof v === 'string') { if ((NAME_FIELDS.has(field) && v !== NAME_WITHHELD) || (field === 'label' && people.has(v))) out.push(v); }
    else if (Array.isArray(v)) v.forEach((x) => walk(x, field));
    else if (v && typeof v === 'object') {
      const nameField = field === 'store' ? 'name' : field === 'leaks' && (v as { kind?: unknown }).kind === 'merchant' ? 'label' : null;
      for (const [k, x] of Object.entries(v)) walk(x, k === nameField ? 'merchant' : k);
    }
  };
  for (const m of rows) if (m.role === 'tool_result') try { walk(JSON.parse(m.content), ''); } catch { /* no JSON holds no fields */ }
  return out;
}

/** Earlier questions with their answers; a question the provider never answered is left out. */
function answeredTurns(rows: ChatMessageRow[], codes: Codes): ModelMessage[] {
  const out: ModelMessage[] = [];
  rows.forEach((m, i) => {
    if (m.role === 'assistant') out.push(assistant(codes.hide(m.content)));
    else if (m.role === 'user' && rows.slice(i + 1).find((n) => n.role === 'user' || n.role === 'assistant')?.role === 'assistant') out.push(user(codes.hide(m.content, true)));
  });
  return out;
}

/** A tool call's arguments as the JSON text the tools, the thread and the model share. */
const argsText = (c: ModelToolCall): string => (typeof c.arguments === 'string' ? c.arguments : JSON.stringify(c.arguments));

/** JSON with codes in it as the thread keeps it: with the names. Text that is no JSON stays as it is. */
function named(json: string, codes: Codes): string {
  try {
    return JSON.stringify(codes.showIn(JSON.parse(json || '{}')).value);
  } catch {
    return json;
  }
}

async function runCall(call: ModelToolCall, ctx: ToolCtx, codes: Codes, onEvent: (e: ChatEvent) => void): Promise<string> {
  const def = registry.get(call.name);
  let args: unknown;
  try {
    const back = codes.showIn(JSON.parse(argsText(call) || '{}'));
    // A code that nobody was given is no name: no tool looks for it, and the owner is not asked about it.
    if (back.unknown.length) return JSON.stringify({ ok: false, error: `unknown code ${[...new Set(back.unknown)].join(', ')}: write a code exactly as you were given it` });
    args = back.value;
  } catch {
    return JSON.stringify({ ok: false, error: 'invalid arguments: not JSON' });
  }
  if (def?.write) {
    const ok = await new Promise<boolean>((resolve) => onEvent({ type: 'confirm', name: call.name, args, resolve }));
    if (!ok) return JSON.stringify({ ok: false, error: 'declined by the owner' });
  }
  const r = await runTool(call.name, JSON.stringify(args), ctx);
  if (r.ok && def?.write) onEvent({ type: 'wrote', name: call.name });
  return r.ok ? r.json : JSON.stringify(r);
}

// The noun each tool shows in the "opgezocht: …" source line (string ids from the prototype dictionaries).
const NOUNS: Record<string, string> = {
  get_cycle_summary: 'period-overview', query_transactions: 'transactions', get_category_history: 'category-history', get_receipt_items: 'receipt-lines',
  get_grocery_breakdown: 'receipts-this-period', get_commitments: 'fixed-costs', get_upcoming: 'what-is-coming', get_goals: 'goals',
  check_purchase: 'can-i-afford-it', get_reference_budgets: 'typical-budgets', get_leaks: 'leaks',
  get_liabilities: 'outstanding', get_fixed_with_end_date: 'fixed-costs', get_calendar: 'calendar', get_spend_tree: 'spend-tree', get_ranked: 'biggest-spends',
  compare_cycles: 'compare-periods', get_movers: 'movers', get_patterns: 'patterns', get_receipt_coverage: 'receipts-this-period', get_health_score: 'health',
  simulate_plan: 'simulation', get_plan_proposal: 'proposal', add_to_wishlist: 'wishes', log_cash: 'cash', acknowledge_alert: 'notifications',
  store_spend: 'shops',
};
// Mid-sentence nouns start lower case.

export function toolLabel(name: string, lang: Lang): string {
  const id = NOUNS[name];
  if (!id) return name;
  const s = t(id, lang);
  return s.charAt(0).toLocaleLowerCase(lang) + s.slice(1);
}

/** "opgezocht: periodeoverzicht, stijgers" — each tool once, in the order asked. */
export function lookedUp(names: string[], lang: Lang): string {
  const labels = [...new Set(names)].map((n) => toolLabel(n, lang));
  return labels.length ? `${t('looked-up', lang)}: ${labels.join(lang === 'ar' ? '، ' : ', ')}` : '';
}
