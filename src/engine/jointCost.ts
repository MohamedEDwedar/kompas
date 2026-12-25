/** A payment of a fixed cost, or money of an income. `cents` above zero. `joint`: on a joint account. */
export interface SeriesRow { id: number; day: string; cents: number; joint: boolean }
export interface Series { cents: number; cadence: string }
export type SeriesKind = 'commitment' | 'income';

export const paysToo = (_kind: SeriesKind, _s: Series, _rows: readonly SeriesRow[], _row: SeriesRow): boolean | null => null; // not built yet
export const ofWhichAccount = (_kind: SeriesKind, _s: Series, _rows: readonly SeriesRow[]): { joint: boolean; leave: number[] } => ({ joint: false, leave: [-1] }); // not built yet
