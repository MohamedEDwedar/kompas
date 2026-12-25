import type { NewRow, Store, StoredRow } from '@/integrations/translate/flow';

// Test support (not a test file): the stored translations in memory, with the rules the table will have: one row per kind,
// text and language, and a row that exists is never replaced.
export interface MemoryStore extends Store {
  rows: (StoredRow & Omit<NewRow, 'origin'>)[];
  /** An edit of the owner. */
  edit: (kind: StoredRow['kind'], source: string, lang: NewRow['lang'], text: string) => void;
  leave: (ids: number[], now: Date) => Promise<void>;
}
export function memoryStore(): MemoryStore {
  const rows: MemoryStore['rows'] = [];
  const at = (kind: string, source: string, lang: string) => rows.find((r) => r.kind === kind && r.source === source && r.lang === lang);
  return {
    rows,
    edit: (kind, source, lang, text) => {
      const user = { kind, source, sourceLang: null, lang, text, origin: 'user' as const, checked: 'ok' as const };
      const r = at(kind, source, lang);
      if (r) Object.assign(r, user);
      else rows.push({ ...user, id: rows.length + 1 });
    },
    get: async (kind, sources, lang) => new Map(sources.flatMap((s) => { const r = at(kind, s, lang); return r ? [[s, { ...r }] as const] : []; })),
    add: async (fresh) => {
      const before = rows.length;
      for (const r of fresh) if (!at(r.kind, r.source, r.lang)) rows.push({ ...r, id: rows.length + 1 });
      return rows.length - before;
    },
    flagged: async (lang, limit) => rows.filter((r) => r.lang === lang && r.checked === 'flagged' && r.origin === 'machine').slice(0, limit),
    improve: async (id, text) => { const r = rows.find((x) => x.id === id); if (r && r.origin !== 'user') Object.assign(r, { text, origin: 'ai', checked: 'polished' }); },
    settle: async (ids) => { for (const r of rows) if (ids.includes(r.id) && r.checked === 'flagged') r.checked = 'ok'; },
    leave: async (ids) => { for (const r of rows) if (ids.includes(r.id) && r.checked === 'flagged') r.checked = 'left'; },
  };
}
