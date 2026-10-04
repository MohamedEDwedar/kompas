import type { ComponentType } from 'react';
import type { Db } from '@/data/db';
import type { ParsedReceipt } from './schema';

// Phase 7 (phone spec §9): every way a receipt reaches Kompas has this one shape. A store source logs in once
// in a WebView, lists the receipts since a date and hands each over in the §9.1 shape — the same one the photo
// path produces — so items, kinds and the bank match work the same for all of them.
export type SourceAuth = 'webview_oauth' | 'credentials' | 'token_paste' | 'email_api' | 'none';
export interface SourceHealth { loggedIn: boolean; lastSyncAt: string | null; lastError: string | null; consecutiveFailures: number }
export interface ReceiptSummary { externalId: string; purchasedAt: string; totalCents: number | null; store?: string | null }
export type NormalisedReceipt = ParsedReceipt;
/** A store receipt as its source hands it over: the §9.1 shape plus the store's raw response (kept in raw_source). */
export type SourcedReceipt = NormalisedReceipt & { raw?: string };
/** Opens the login page and resolves with the intercepted redirect URL. */
export interface LoginContext {
  openWebView(opts: { startUrl: string; redirectPrefix: string; title: string; keepSession?: boolean }): Promise<string>;
  /** Phase 9 (Jumbo): the store's own e-mail/password form; resolves with what the owner typed. */
  askCredentials?(opts: { title: string }): Promise<{ username: string; password: string }>;
}

/** What the rest of the app may know about a source; read through the registry (descriptors()), never an adapter. */
export interface SourceDescriptor {
  id: string; name: string; shortName: string; kind: 'store' | 'photo' | 'mail'; auth: SourceAuth;
  brand?: { color: string; fg: string }; loginUrl?: string; signedOutSub?: string; /* i18n id of the signed-out sub line, default "not signed in" */
  chain?: { pattern: RegExp; label: string }; merchantAliases: string[];
  /** A component the app root mounts for sources that need a UI host (renders nothing where it cannot run). */
  host?: ComponentType;
  repairReceipts?: boolean; // the one-time receipt repair re-fetches this source's stored receipts
}

export interface ReceiptSource {
  id: string;
  displayName: string; // a brand name, shown as-is ('photo' and 'mail' render their own i18n label)
  auth: SourceAuth;
  merchantAliases: string[];
  login(ctx: LoginContext): Promise<void>;
  logout(): Promise<void>;
  health(db: Db): Promise<SourceHealth>;
  listReceipts(since: Date): Promise<ReceiptSummary[]>;
  getReceipt(externalId: string): Promise<SourcedReceipt>;
}

/** This source cannot run right now (e.g. its UI host is not mounted): skip it this sync, no failure. */
export class SourceUnavailable extends Error {}

/** The store refused the saved login (a second 401): the owner has to log in again. */
export class NotLoggedIn extends Error { constructor(public sourceId: string) { super(`${sourceId}: not logged in`); } }
