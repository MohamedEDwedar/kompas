// Hybrid logical clock: wall ms + counter + member id, a total order that survives clock skew.
export interface Hlc { wall: number; counter: number; member: string }

export const compareHlc = (a: Hlc, b: Hlc): number =>
  a.wall - b.wall || a.counter - b.counter || (a.member < b.member ? -1 : a.member > b.member ? 1 : 0);

/** A remote clock further ahead than this is a broken or hostile clock and is never adopted. */
export const MAX_DRIFT_MS = 24 * 3600 * 1000;
const MAX_COUNTER = 99999; // encodeHlc pads the counter to 5 digits; past it the wall moves 1 ms instead

const norm = (wall: number, counter: number, member: string): Hlc =>
  counter > MAX_COUNTER ? { wall: wall + 1, counter: 0, member } : { wall, counter, member };

export function tick(prev: Hlc, now: number, member: string): Hlc {
  const wall = Math.max(prev.wall, now);
  return norm(wall, wall === prev.wall ? prev.counter + 1 : 0, member);
}

/** The local clock after seeing `remote`: greater than both (a remote beyond now + MAX_DRIFT_MS is ignored), owned by the local member. */
export function receive(local: Hlc, remote: Hlc, now: number): Hlc {
  if (remote.wall > now + MAX_DRIFT_MS) return tick(local, now, local.member);
  const wall = Math.max(local.wall, remote.wall, now);
  return norm(wall, Math.max(wall === local.wall ? local.counter : -1, wall === remote.wall ? remote.counter : -1) + 1, local.member);
}

// Sortable text: 13-digit wall : 5-digit counter : member. Member ids must not sort differently from their code units
// (they are compared with < in compareHlc too), and may contain ':' (the member is the rest of the string).
export const encodeHlc = (h: Hlc): string => `${String(h.wall).padStart(13, '0')}:${String(h.counter).padStart(5, '0')}:${h.member}`;
export const decodeHlc = (s: string): Hlc => ({ wall: Number(s.slice(0, 13)), counter: Number(s.slice(14, 19)), member: s.slice(20) });
