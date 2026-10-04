import type { OAuthApp } from '@/integrations/oauth/types';
import cfg from '../../../../../config/mail.json';
import { bareAddress, getJson, MailHttpError, type MailAccountKind, type MailAttachment, type MailHeader, type MailProvider, type MailProviderDescriptor } from '../../types';
import { base64ToBytes, base64ToText } from '../../base64';
import { htmlToText } from '../../htmlToText';

// Microsoft Graph, read-only (delegated Mail.Read; personal Microsoft accounts allowed).
const BASE = 'https://graph.microsoft.com/v1.0/me';
interface GraphMessage { id: string; from: { emailAddress: { address: string } }; subject: string | null; receivedDateTime: string; parentFolderId?: string }
const get = <T,>(url: string, token: string) => getJson<T>('graph', url, token);

/** The owner's own and discarded mail: never triaged. Well-known folder names (Graph mailFolder docs). */
const NOT_TRIAGED = ['sentitems', 'drafts', 'junkemail', 'deleteditems'];

/** The ids of the NOT_TRIAGED folders; a folder the mailbox does not have (404) is left out. */
async function excludedFolderIds(token: string): Promise<Set<string>> {
  const ids = await Promise.all(NOT_TRIAGED.map(async (name) => {
    try {
      return (await get<{ id: string }>(`${BASE}/mailFolders/${name}?$select=id`, token)).id;
    } catch (e) {
      if (e instanceof MailHttpError && e.status === 404) return null;
      throw e;
    }
  }));
  return new Set(ids.filter((id): id is string => typeof id === 'string'));
}

export const graph: MailProvider = {
  id: 'graph',
  async profile(token) {
    const p = await get<{ mail: string | null; userPrincipalName: string }>(BASE, token);
    return { address: (p.mail ?? p.userPrincipalName).toLowerCase() };
  },
  async listHeaders(token, q) {
    const from = q.from?.map((f) => (f.startsWith('*@') ? `endswith(from/emailAddress/address,'${f.slice(1)}')` : `from/emailAddress/address eq '${f}'`));
    // ponytail: if Graph answers InefficientFilter for endswith, drop the wildcard senders here and post-filter.
    const filter = [`receivedDateTime ge ${q.since}T00:00:00Z`, from?.length ? `(${from.join(' or ')})` : null, q.allMail ? "inferenceClassification eq 'focused'" : null].filter(Boolean).join(' and ');
    // /me/messages spans every folder. allMail (mail triage) drops Sent Items, Drafts, Junk Email and Deleted Items by
    // parentFolderId — resolved once per listing, i.e. once per sync — so mail that rules move into Inbox subfolders
    // or Archive is still read. The approved senders' listing keeps every folder: their payment path does not depend
    // on where the owner filed the mail.
    const excluded = q.allMail ? await excludedFolderIds(token) : null;
    let url: string | undefined = `${BASE}/messages?$filter=${encodeURIComponent(filter)}&$select=id,from,subject,receivedDateTime,parentFolderId&$orderby=receivedDateTime desc&$top=100`;
    const out: MailHeader[] = [];
    while (url && out.length < (q.max ?? 500)) {
      const page: { value: GraphMessage[]; '@odata.nextLink'?: string } = await get(url, token);
      out.push(...page.value.filter((m) => !(m.parentFolderId && excluded?.has(m.parentFolderId))).map((m) => ({ id: m.id, from: bareAddress(m.from.emailAddress.address), subject: m.subject ?? '', receivedAt: m.receivedDateTime })));
      url = page['@odata.nextLink'];
    }
    // The listing already carries the headers; `skip` only spares the caller the mail it has.
    const known = q.skip ? await q.skip(out.map((h) => h.id)) : null;
    return known ? out.filter((h) => !known.has(h.id)) : out;
  },
  async getMessage(token, id) {
    const m = await get<GraphMessage & { body: { contentType: 'text' | 'html'; content: string }; hasAttachments: boolean }>(`${BASE}/messages/${id}?$select=id,from,subject,receivedDateTime,body,hasAttachments`, token);
    const html = m.body.contentType === 'html' ? m.body.content : null;
    const attachments: MailAttachment[] = m.hasAttachments
      ? (await get<{ value: { name: string; contentType: string; contentBytes?: string }[] }>(`${BASE}/messages/${id}/attachments`, token)).value
        .filter((a) => a.contentBytes && (a.contentType === 'application/pdf' || a.contentType.startsWith('text/')))
        .map((a) => ({ name: a.name, mime: a.contentType, data: async () => base64ToBytes(a.contentBytes!) }))
      : [];
    return { id: m.id, from: bareAddress(m.from.emailAddress.address), subject: m.subject ?? '', receivedAt: m.receivedDateTime, text: html ? htmlToText(html) : m.body.content, html, attachments };
  },
};
export const provider = graph;

// Personal or work/school Microsoft account (review B8 follow-up): "Open e-mail" needs outlook.live.com for the one
// and Outlook on the web (outlook.office.com) for the other. The sign-in says which: the tokens' `tid` (tenant) claim
// is this fixed id for personal accounts. Only the payload is decoded — a display choice, nothing is trusted on it.
export const MS_CONSUMER_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';
/** Microsoft's consumer domains (Outlook.com); any other address on Graph is a work or school account. */
const CONSUMER_MS = /@(outlook|hotmail|live|msn|passport|windowslive)\.[a-z.]+$/i;

function jwtTenant(token: string | null | undefined): string | null {
  const part = token?.split('.')[1];
  if (!part) return null;
  try {
    const tid = (JSON.parse(base64ToText(part)) as { tid?: unknown }).tid;
    return typeof tid === 'string' && tid ? tid : null;
  } catch {
    return null;
  }
}

/** From the id token (openid), else the access token (a personal account's is often opaque); null when neither says. */
export function graphAccountKind(t: { idToken?: string | null; accessToken?: string | null }): MailAccountKind | null {
  const tid = jwtTenant(t.idToken) ?? jwtTenant(t.accessToken);
  return tid === null ? null : tid === MS_CONSUMER_TENANT ? 'consumer' : 'work';
}

// Microsoft takes the app's own "kompas" scheme (kompas://auth/mail-callback) and has no revocation endpoint.
const oauth = (): OAuthApp => {
  const c = cfg.graph;
  return { clientId: c.clientId, authorizationEndpoint: c.authorizationEndpoint, tokenEndpoint: c.tokenEndpoint, scopes: c.scopes, redirect: { scheme: c.redirectScheme, path: 'auth/mail-callback' }, extraAuthParams: {} };
};

export const descriptor: MailProviderDescriptor = {
  id: 'graph',
  name: 'Outlook',
  rowLabel: 'Outlook / Microsoft 365',
  connectedToastId: 'outlook-connected-read-only',
  get oauth() { return oauth(); },
  // A personal account on outlook.live.com; a work or school one on Outlook on the web's deeplink (it cannot open
  // outlook.live.com). The kind comes from the sign-in; a mailbox connected before that was stored falls back to its
  // address's domain.
  openMessageUrl: ({ address, messageId, accountKind }) => {
    const id = encodeURIComponent(messageId);
    const work = accountKind ? accountKind === 'work' : !!address && !CONSUMER_MS.test(address);
    return work ? `https://outlook.office.com/mail/deeplink/read/${id}` : `https://outlook.live.com/mail/0/inbox/id/${id}`;
  },
  accountKindOf: graphAccountKind,
  configured: () => !!cfg.graph.clientId,
};
