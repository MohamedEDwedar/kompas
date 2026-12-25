import type { NewRow, Store, StoredRow } from '@/integrations/translate/flow';

// Test support (not a test file): the stored translations in memory, with the rules the table will have: one row per kind,
// text and language, and a row that exists is never replaced, but for one a model left without a translation.
export interface MemoryStore extends Store {
  rows: (StoredRow & Omit<NewRow, 'origin'>)[];
  /** An edit of the owner. */
  edit: (kind: StoredRow['kind'], source: string, lang: NewRow['lang'], text: string) => void;
}
export function memoryStore(): MemoryStore {
  const rows: MemoryStore['rows'] = [];
  const at = (kind: string, source: string, lang: string) => rows.find((r) => r.kind === kind && r.source === source && r.lang === lang);
  const among = (ids: number[]) => rows.filter((r) => ids.includes(r.id) && (r.checked === 'flagged' || r.checked === 'left'));
  return {
    rows,
    edit: (kind, source, lang, text) => {
      const user = { kind, source, sourceLang: null, lang, text, origin: 'user' as const, checked: 'ok' as const, leftBy: null };
      const r = at(kind, source, lang);
      if (r) Object.assign(r, user);
      else rows.push({ ...user, id: rows.length + 1 });
    },
    get: async (kind, sources, lang) => new Map(sources.flatMap((s) => { const r = at(kind, s, lang); return r ? [[s, { ...r }] as const] : []; })),
    add: async (fresh) => {
      let n = 0;
      for (const r of fresh) {
        const there = at(r.kind, r.source, r.lang);
        if (there && !(there.origin === 'none' && there.checked === 'left')) continue;
        if (there) Object.assign(there, r);
        else rows.push({ ...r, id: rows.length + 1 });
        n++;
      }
      return n;
    },
    flagged: async (lang, limit, model) => rows.filter((r) => r.lang === lang && r.origin === 'machine' && (r.checked === 'flagged' || (r.checked === 'left' && r.leftBy !== model))).slice(0, limit),
    improve: async (id, text) => { const r = rows.find((x) => x.id === id); if (r && r.origin !== 'user') Object.assign(r, { text, origin: 'ai', checked: 'polished', leftBy: null }); },
    settle: async (ids) => { for (const r of among(ids)) Object.assign(r, { checked: 'ok', leftBy: null }); },
    leave: async (ids, model) => { for (const r of among(ids)) Object.assign(r, { checked: 'left', leftBy: model }); },
  };
}
