import type { Db } from '@/data/db';
import type { AgendaTask } from '@/engine/agenda';
import { trStored } from '@/i18n';
import type { FlowItem, Target } from '@/integrations/translate';
import { readShown, type ReadItem, type ShownText } from './read';

// The words of a mail in the Agenda: an item's title and its line. What somebody typed, here or in the household, is that person's
// own: it is not translated. The stored title and line never change; a page gets what it shows beside them.

export type AgendaSource = Pick<AgendaTask, 'id' | 'source' | 'status' | 'title' | 'summary'> & { ownerEdited: boolean };
export interface AgendaTexts { title: ShownText; summary: ShownText | null }

const item = (raw: string): FlowItem => ({ kind: 'agenda_text', raw, known: [] });
/** Open, and as the mail said it: the owner's own words are never offered. */
const offered = (r: Omit<AgendaSource, 'id'>): boolean => r.source === 'mail' && r.status === 'open' && !r.ownerEdited && !!r.title;
/** What of an item may be offered for translation; the step after a sync and the pages ask the same. */
export const agendaItems = (r: Omit<AgendaSource, 'id'>): FlowItem[] => (offered(r) ? [r.title, r.summary].filter((t): t is string => !!t).map(item) : []);

/**
 * What the items of mail show, by id, and what of them can still be asked for. `summary`: the line too (a list shows titles only).
 * A done or edited item keeps the translation it had; a title the owner changed shows as a typed one.
 */
export async function readAgendaTexts(db: Db, rows: readonly AgendaSource[], lang: Target, o: { summary: boolean }): Promise<{ texts: Map<number, AgendaTexts>; missing: ReadItem[] }> {
  const mail = rows.filter((r) => r.source === 'mail' && r.title);
  const line = (r: AgendaSource) => (o.summary && r.summary) || null;
  const read = await readShown(db, mail.flatMap((r) => [r.title, line(r)].flatMap((raw, i): ReadItem[] => (raw ? [{ key: r.id * 2 + i, raw, item: item(raw), offer: offered(r) }] : []))), lang);
  const shown = (r: AgendaSource, i: 0 | 1, raw: string): ShownText => {
    const s = read.shown[r.id * 2 + i];
    return r.ownerEdited && s.by === null && !read.asReceived ? { text: trStored(raw, lang), original: null, by: null } : s;
  };
  return { texts: new Map(mail.map((r) => { const l = line(r); return [r.id, { title: shown(r, 0, r.title), summary: l ? shown(r, 1, l) : null }]; })), missing: read.missing };
}
