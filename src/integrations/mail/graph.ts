import { bareAddress, getJson, type MailAttachment, type MailHeader, type MailProvider } from './types';
import { base64ToBytes } from './base64';
import { htmlToText } from './htmlToText';

// Microsoft Graph, read-only (delegated Mail.Read; personal Microsoft accounts allowed).
const BASE = 'https://graph.microsoft.com/v1.0/me';
interface GraphMessage { id: string; from: { emailAddress: { address: string } }; subject: string | null; receivedDateTime: string }
const get = <T,>(url: string, token: string) => getJson<T>('graph', url, token);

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
    // allMail (mail triage) reads the Inbox folder only: /me/messages also spans Sent Items, Drafts, Junk Email and
    // Deleted Items. The approved senders' listing keeps every folder, so their payment path does not depend on
    // where the owner filed the mail.
    const folder = q.allMail ? `${BASE}/mailFolders/inbox/messages` : `${BASE}/messages`;
    let url: string | undefined = `${folder}?$filter=${encodeURIComponent(filter)}&$select=id,from,subject,receivedDateTime&$orderby=receivedDateTime desc&$top=100`;
    const out: MailHeader[] = [];
    while (url && out.length < (q.max ?? 500)) {
      const page: { value: GraphMessage[]; '@odata.nextLink'?: string } = await get(url, token);
      out.push(...page.value.map((m) => ({ id: m.id, from: bareAddress(m.from.emailAddress.address), subject: m.subject ?? '', receivedAt: m.receivedDateTime })));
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
