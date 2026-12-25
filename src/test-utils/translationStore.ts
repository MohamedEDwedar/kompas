import { and, eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { translationStore } from '@/data/repos/textTranslations';
import { textTranslations } from '@/data/schema';
import type { NewRow, Store, StoredRow } from '@/integrations/translate/flow';

// Test support (not a test file): the stored translations in memory, with the rules the table has: one row per kind, text
// and language, and a row that exists is never replaced, but for one a model left without a translation.
export interface MemoryStore extends Store {
  rows: (StoredRow & Omit<NewRow, 'origin'>)[];
  /** An edit of the owner. */
  edit: (kind: StoredRow['kind'], source: string, lang: NewRow['lang'], text: string) => void;
}
const EDITED_AT = '2026-10-10T09:00:00.000Z';
export function memoryStore(): MemoryStore {
  const rows: MemoryStore['rows'] = [];
  const at = (kind: string, source: string, lang: string) => rows.find((r) => r.kind === kind && r.source === source && r.lang === lang);
  const among = (ids: number[]) => rows.filter((r) => ids.includes(r.id) && (r.checked === 'flagged' || r.checked === 'left'));
  return {
    rows,
    edit: (kind, source, lang, text) => {
      const user = { kind, source, sourceLang: null, lang, text, origin: 'user' as const, checked: 'ok' as const, leftBy: null, updatedAt: EDITED_AT };
      const r = at(kind, source, lang);
      if (r) Object.assign(r, user);
      else rows.push({ ...user, id: rows.length + 1 });
    },
    get: async (kind, sources, lang) => new Map(sources.flatMap((s) => { const r = at(kind, s, lang); return r ? [[s, { ...r }] as const] : []; })),
    add: async (fresh, now) => {
      let n = 0;
      for (const f of fresh) {
        const r = { ...f, updatedAt: now.toISOString() };
        const there = at(r.kind, r.source, r.lang);
        if (there && !(there.origin === 'none' && there.checked === 'left')) continue;
        if (there) Object.assign(there, r);
        else rows.push({ ...r, id: rows.length + 1 });
        n++;
      }
      return n;
    },
    flagged: async (lang, limit, model) => rows.filter((r) => r.lang === lang && r.origin === 'machine' && (r.checked === 'flagged' || (r.checked === 'left' && r.leftBy !== model))).slice(0, limit),
    improve: async (id, text, now) => { const r = rows.find((x) => x.id === id); if (r && r.origin !== 'user') Object.assign(r, { text, origin: 'ai', checked: 'polished', leftBy: null, updatedAt: now.toISOString() }); },
    settle: async (ids, now) => { for (const r of among(ids)) Object.assign(r, { checked: 'ok', leftBy: null, updatedAt: now.toISOString() }); },
    leave: async (ids, model, now) => { for (const r of among(ids)) Object.assign(r, { checked: 'left', leftBy: model, updatedAt: now.toISOString() }); },
  };
}

/**
 * The one in memory with the real table beside it: every call goes to both, and they must agree on what they say and on what
 * they hold after it. So a test that reads `rows` tests the table as well.
 */
export function mirroredStore(db: Db): MemoryStore {
  const mem = memoryStore();
  const table = translationStore(db);
  const key = (r: { kind: string; source: string; lang: string }) => `${r.kind}|${r.source}|${r.lang}`;
  const plain = (r: Record<string, unknown>) => { const { id: _id, createdAt: _at, ...rest } = r; return rest; };
  const sorted = (rows: object[]) => rows.map((r) => plain(r as Record<string, unknown>)).sort((a, b) => key(a as never).localeCompare(key(b as never)));
  /** The ids of the table for ids of the one in memory. */
  const idsOf = async (ids: number[]) => {
    const wanted = new Set(mem.rows.filter((r) => ids.includes(r.id)).map(key));
    return (await db.select().from(textTranslations)).filter((r) => wanted.has(key(r))).map((r) => r.id);
  };
  const same = async () => expect(sorted(await db.select().from(textTranslations))).toEqual(sorted(mem.rows));
  const both = async (one: Promise<void>, two: Promise<void>) => { await one; await two; await same(); };
  return {
    rows: mem.rows,
    // At once, in the middle of a run: the driver of the tests runs the statement before it returns.
    edit: (kind, source, lang, text) => {
      mem.edit(kind, source, lang, text);
      const user = { sourceLang: null, text, origin: 'user' as const, checked: 'ok' as const, leftBy: null, updatedAt: EDITED_AT };
      const there = and(eq(textTranslations.kind, kind), eq(textTranslations.source, source), eq(textTranslations.lang, lang));
      const has = db.select().from(textTranslations).where(there) as unknown as { all: () => unknown[] };
      const write = has.all().length ? db.update(textTranslations).set(user).where(there) : db.insert(textTranslations).values({ kind, source, lang, createdAt: EDITED_AT, ...user });
      (write as unknown as { run: () => void }).run();
    },
    get: async (kind, sources, lang) => {
      const [a, b] = [await mem.get(kind, sources, lang), await table.get(kind, sources, lang)];
      const seen = (m: ReadonlyMap<string, object>) => [...m].map(([s, r]) => { const { text, origin, checked, leftBy, updatedAt } = r as StoredRow; return [s, text, origin, checked, leftBy, updatedAt]; }).sort();
      expect(seen(b)).toEqual(seen(a));
      return a;
    },
    add: async (fresh, now) => { const n = await mem.add(fresh, now); expect(await table.add(fresh, now)).toBe(n); await same(); return n; },
    flagged: async (lang, limit, model) => {
      const a = await mem.flagged(lang, limit, model);
      expect((await table.flagged(lang, limit, model)).map((r) => [r.kind, r.source, r.text])).toEqual(a.map((r) => [r.kind, r.source, r.text]));
      return a;
    },
    improve: async (id, text, now) => { const [other] = await idsOf([id]); await both(mem.improve(id, text, now), table.improve(other, text, now)); },
    settle: async (ids, now) => { const other = await idsOf(ids); await both(mem.settle(ids, now), table.settle(other, now)); },
    leave: async (ids, model, now) => { const other = await idsOf(ids); await both(mem.leave(ids, model, now), table.leave(other, model, now)); },
  };
}
