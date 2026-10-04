import type { OAuthApp } from '@/integrations/oauth/types';
import cfg from '../../../../../config/mail.json';
import { bareAddress, getJson, type MailAttachment, type MailHeader, type MailProvider, type MailProviderDescriptor, type MailQuery } from '../../types';
import { base64ToBytes, base64ToText } from '../../base64';
import { htmlToText } from '../../htmlToText';

// Gmail REST, read-only (scope https://www.googleapis.com/auth/gmail.readonly).
const BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';
interface GmailPart { mimeType: string; filename?: string; headers?: { name: string; value: string }[]; body?: { data?: string; attachmentId?: string; size?: number }; parts?: GmailPart[] }
interface GmailMessage { id: string; internalDate: string; payload: GmailPart }
const get = <T,>(url: string, token: string) => getJson<T>('gmail_api', url, token);
/** Metadata requests in flight at once: well inside Gmail's per-user quota, and ~8× faster than one by one. */
const METADATA_CONCURRENCY = 8;

/** `fn` over `items` with at most `limit` running at once; results in input order, the first error rejects. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

function qFor(q: MailQuery): string {
  const parts = [`after:${q.since.replace(/-/g, '/')}`];
  if (q.from?.length) parts.push(`(${q.from.map((f) => `from:${f.replace(/^\*@/, '')}`).join(' OR ')})`);
  if (q.subjectKeywords?.length) parts.push(`(${q.subjectKeywords.map((k) => `subject:"${k}"`).join(' OR ')})`);
  // allMail (mail triage): not the bulk tabs, and never the owner's own sent mail, drafts, chats, spam or trash.
  if (q.allMail) parts.push('-category:promotions -category:social -category:forums -in:sent -in:drafts -in:chats -in:spam -in:trash');
  return parts.join(' ');
}

function headerOf(m: GmailMessage): MailHeader {
  const h = (name: string) => m.payload.headers?.find((x) => x.name.toLowerCase() === name.toLowerCase())?.value ?? '';
  return { id: m.id, from: bareAddress(h('From')), subject: h('Subject'), receivedAt: new Date(Number(m.internalDate)).toISOString() };
}

function walk(part: GmailPart, token: string, id: string, acc: { text: string; html: string | null; attachments: MailAttachment[] }) {
  if (part.body?.attachmentId && (part.mimeType === 'application/pdf' || part.mimeType.startsWith('text/'))) {
    const attachmentId = part.body.attachmentId;
    acc.attachments.push({ name: part.filename ?? '', mime: part.mimeType, data: async () => base64ToBytes((await get<{ data: string }>(`${BASE}/messages/${id}/attachments/${attachmentId}`, token)).data) });
  } else if (part.body?.data && part.mimeType === 'text/plain' && !acc.text) acc.text = base64ToText(part.body.data);
  else if (part.body?.data && part.mimeType === 'text/html' && !acc.html) acc.html = base64ToText(part.body.data);
  part.parts?.forEach((p) => walk(p, token, id, acc));
}

export const gmail: MailProvider = {
  id: 'gmail_api',
  async profile(token) {
    return { address: (await get<{ emailAddress: string }>(`${BASE}/profile`, token)).emailAddress.toLowerCase() };
  },
  async listHeaders(token, q) {
    const ids: string[] = [];
    let pageToken: string | undefined;
    do {
      const page = await get<{ messages?: { id: string }[]; nextPageToken?: string }>(`${BASE}/messages?maxResults=100&q=${encodeURIComponent(qFor(q))}${pageToken ? `&pageToken=${pageToken}` : ''}`, token);
      ids.push(...(page.messages ?? []).map((m) => m.id));
      pageToken = page.nextPageToken;
    } while (pageToken && ids.length < (q.max ?? 500));
    const listed = ids.slice(0, q.max ?? 500);
    const known = q.skip ? await q.skip(listed) : new Set<string>();
    // One metadata request per message not seen before, a few at a time (the batch endpoint is multipart; not worth it yet).
    return mapLimit(listed.filter((id) => !known.has(id)), METADATA_CONCURRENCY, async (id) =>
      headerOf(await get<GmailMessage>(`${BASE}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`, token)));
  },
  async getMessage(token, id) {
    const m = await get<GmailMessage>(`${BASE}/messages/${id}?format=full`, token);
    const acc = { text: '', html: null as string | null, attachments: [] as MailAttachment[] };
    walk(m.payload, token, id, acc);
    return { ...headerOf(m), text: acc.text || (acc.html ? htmlToText(acc.html) : ''), html: acc.html, attachments: acc.attachments };
  },
};
export const provider = gmail;

// Google's Android OAuth clients take only a redirect whose scheme is the app's package name, in the one-slash form
// ("nl.kompas.app:/auth/mail-callback"). app.json registers the scheme; app/auth/mail-callback.tsx receives it.
const oauth = (): OAuthApp => {
  const c = cfg.gmail_api;
  const path = 'auth/mail-callback';
  return {
    clientId: c.clientId, authorizationEndpoint: c.authorizationEndpoint, tokenEndpoint: c.tokenEndpoint, revocationEndpoint: c.revocationEndpoint, scopes: c.scopes,
    redirect: { native: `${c.redirectScheme}:/${path}`, scheme: c.redirectScheme, path }, extraAuthParams: { access_type: 'offline', prompt: 'consent' },
  };
};

export const descriptor: MailProviderDescriptor = {
  id: 'gmail_api',
  name: 'Gmail',
  rowLabel: 'Gmail',
  connectedToastId: 'gmail-connected-read-only',
  get oauth() { return oauth(); },
  // The mailbox the mail is in (`authuser`, not whichever account is /u/0); without the address, the old link.
  openMessageUrl: ({ address, messageId }) => address ? `https://mail.google.com/mail/?authuser=${encodeURIComponent(address)}#all/${messageId}` : `https://mail.google.com/mail/u/0/#all/${messageId}`,
  configured: () => !!cfg.gmail_api.clientId,
};
