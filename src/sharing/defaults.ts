import type { Db } from '@/data/db';

export const SHARE_DEFAULTS_KEY = 'share.defaults';
export type DefaultSplit = { mode: 'equal' } | { mode: 'income' } | { mode: 'custom'; percents: Record<string, number> };
// Not written yet: the tests come first.
export async function getShareDefaults(_db: Db): Promise<Record<string, DefaultSplit>> { return {}; }
export async function setShareDefault(_db: Db, _categoryKey: string, _split: DefaultSplit | null): Promise<void> { /* nothing yet */ }
export const defaultFor = (_defaults: Readonly<Record<string, DefaultSplit>>, _categoryKey: string | null, _memberIds: readonly string[]): DefaultSplit | null => null;
