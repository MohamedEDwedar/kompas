// Phase 6c Task 2 (phone spec §25): the read-only mail provider shape both Gmail and Microsoft Graph implement.
export interface MailHeader { id: string; from: string; subject: string; receivedAt: string } // from = bare address, lower-case
export interface MailAttachment { name: string; mime: string; data: () => Promise<Uint8Array> }
export interface MailMessage extends MailHeader { text: string; html: string | null; attachments: MailAttachment[] }
/** `allMail` (mail triage, spec §4.1): every sender, minus Gmail's Promotions/Social/Forums tabs and Outlook's "Other",
 *  and never the owner's sent mail, drafts, chats, spam or trash (Gmail's `in:` exclusions; Graph's well-known folders). */
export interface MailQuery {
  since: string; from?: string[]; subjectKeywords?: string[]; max?: number; allMail?: boolean;
  /** The ids the caller already has: called once with every listed id (up to `max`); those are left out of the
   *  result before any per-message request (Gmail's metadata fetch). */
  skip?: (ids: string[]) => Promise<Set<string>>;
}
export interface MailProvider {
  id: 'gmail_api' | 'graph';
  name: string; // brand name, not prose
  listHeaders(token: string, q: MailQuery): Promise<MailHeader[]>; // paginates internally
  getMessage(token: string, id: string): Promise<MailMessage>;
  profile(token: string): Promise<{ address: string }>;
}

/** 401: the access token expired; the caller refreshes once and retries. */
export class MailAuthError extends Error { constructor(public provider: MailProvider['id']) { super(`${provider}: unauthorised`); } }
/** 429: back off until the next sync. */
export class MailRateLimited extends Error { constructor(public provider: MailProvider['id']) { super(`${provider}: rate limited`); } }
/** Any other non-2xx answer; `status` lets a caller treat a 404 as "not there". */
export class MailHttpError extends Error { constructor(public provider: MailProvider['id'], public status: number) { super(`${provider} ${status}`); } }

/** "Name <Addr@X.nl>" → "addr@x.nl". */
export const bareAddress = (from: string) => (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase();

export async function getJson<T>(provider: MailProvider['id'], url: string, token: string): Promise<T> {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 401) throw new MailAuthError(provider);
  if (r.status === 429) throw new MailRateLimited(provider);
  if (!r.ok) throw new MailHttpError(provider, r.status);
  return (await r.json()) as T;
}
