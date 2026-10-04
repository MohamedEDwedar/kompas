/** The one interface every carrier implements (AGENTS.md section 6): dumb byte storage, no knowledge of households. */
export interface Carrier {
  id: string;
  /** A carrier the user drives (a file): runShareSync leaves it alone. */
  manual?: boolean;
  put(name: string, bytes: Uint8Array): Promise<void>;
  list(prefix: string, since?: string): Promise<{ name: string; modified: string }[]>;
  get(name: string): Promise<Uint8Array>;
  remove?(name: string): Promise<void>;
}
/** Offline or a 5xx: try again later. */
export class CarrierUnavailable extends Error {
  /** A rate limit's Retry-After, when the provider said how long to wait. */
  constructor(message?: string, public retryAfterMs?: number) { super(message); }
}
/** Consent needed or the token was refused: nothing is lost. */
export class CarrierAuthRequired extends Error {}
/** The shared folder was deleted. */
export class CarrierFolderGone extends Error {}

/** Peer exchange (same Wi-Fi): not a storage Carrier, and never a household's carrier. `start` advertises and listens; `syncNow` is the user's "sync now nearby" action. Foreground only: the caller `stop()`s it in the background. */
export interface PeerCarrier {
  id: string;
  start(db: import('@/data/db').Db): Promise<void>;
  stop(): void;
  syncNow(): Promise<NearbyResult>;
}
export interface NearbyResult { peers: number; sent: number; received: number; rejected: number; areas: Set<import('../adapters').ShareArea> }
