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
export class CarrierUnavailable extends Error {}
/** Consent needed or the token was refused: nothing is lost. */
export class CarrierAuthRequired extends Error {}
/** The shared folder was deleted. */
export class CarrierFolderGone extends Error {}
