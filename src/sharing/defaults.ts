import type { Db } from '@/data/db';
import { deleteSetting, getSetting, setSetting } from '@/data/repos/settings';
import { renormalise, validateSplit } from '@/engine/split';

// The split a category starts with when the owner shares something in it (C8). It only fills in the sheet: a default never shares anything, and
// it never enters or sends an income. Kept on this phone, by member id, so it goes with the household (clearHousehold drops `share.%`).
export const SHARE_DEFAULTS_KEY = 'share.defaults';
export type DefaultSplit = { mode: 'equal' } | { mode: 'income' } | { mode: 'custom'; percents: Record<string, number> };

/** `v` as a default, null when it is none. Percentages follow the rule of a split: at least one member, none below zero, 100 together. */
function asDefault(v: unknown): DefaultSplit | null {
  const { mode, percents } = (v && typeof v === 'object' ? v : {}) as { mode?: unknown; percents?: unknown };
  if (mode === 'equal' || mode === 'income') return { mode };
  if (mode !== 'custom' || !percents || typeof percents !== 'object' || Array.isArray(percents)) return null;
  const p = percents as Record<string, number>;
  return validateSplit({ mode, percents: p }, Object.keys(p)) === 'ok' ? { mode, percents: { ...p } } : null;
}

/** The stored defaults by category key. What cannot be read is left out. */
export async function getShareDefaults(db: Db): Promise<Record<string, DefaultSplit>> {
  const raw = await getSetting<unknown>(db, SHARE_DEFAULTS_KEY);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).flatMap(([key, v]) => { const d = asDefault(v); return d ? [[key, d] as const] : []; }));
}

/** One category's default; null clears it. */
export async function setShareDefault(db: Db, categoryKey: string, split: DefaultSplit | null): Promise<void> {
  const d = split && asDefault(split);
  if (split && !d) throw new Error('share defaults: percents must add up to 100');
  const all = await getShareDefaults(db);
  if (d) all[categoryKey] = d; else delete all[categoryKey];
  if (Object.keys(all).length) await setSetting(db, SHARE_DEFAULTS_KEY, all); else await deleteSetting(db, SHARE_DEFAULTS_KEY);
}

/**
 * What the sheet opens with for a category, given who is in the household now (`memberIds`, me included): its default, else half. Percentages of a
 * member who left go to the others in their ratio; a member who joined has none until the owner gives them some. When that leaves everything with one
 * member it is half again: the default was made for others. Null with nobody to share with.
 */
export function defaultFor(defaults: Readonly<Record<string, DefaultSplit>>, categoryKey: string | null, memberIds: readonly string[]): DefaultSplit | null {
  if (memberIds.length < 2) return null;
  const d = categoryKey == null ? undefined : defaults[categoryKey];
  if (!d) return { mode: 'equal' };
  if (d.mode !== 'custom') return d;
  const percents = renormalise(d.percents, memberIds);
  const somebodyLeft = Object.keys(d.percents).some((id) => !memberIds.includes(id));
  return somebodyLeft && Object.values(percents).filter((p) => p > 0).length < 2 ? { mode: 'equal' } : { mode: 'custom', percents };
}
