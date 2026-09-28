import { gmail, graph, htmlToText, MailAuthError } from '../index';

// Phase 6c Task 2: the two read-only mail providers over fetch. Fixtures follow the documented response shapes
// ("_source": "docs"); re-record from the owner's mailbox once connected.
const ok = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => body } as Response);
const fixture = (n: string) => require(`../../../../tests/fixtures/mail/${n}`);
afterEach(() => { (global as { fetch?: unknown }).fetch = undefined; });

test('gmail.listHeaders builds a q with after: and from:, then fetches metadata per id', async () => {
  const calls: string[] = [];
  global.fetch = jest.fn((url: string) => { calls.push(url); return url.includes('/messages?') ? ok(fixture('gmail-list.json')) : ok(fixture('gmail-message-full.json')); }) as unknown as typeof fetch;
  const h = await gmail.listHeaders('tok', { since: '2026-06-15', from: ['noreply@bol.com', '*@klarna.com'] });
  expect(decodeURIComponent(calls[0])).toContain('q=after:2026/06/15 (from:noreply@bol.com OR from:klarna.com)');
  expect(calls[1]).toContain('format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date');
  expect(h[0]).toEqual({ id: '18f0aa', from: 'noreply@bol.com', subject: 'Je bestelling 1027443188', receivedAt: '2026-09-11T09:12:00.000Z' });
});

test('gmail.getMessage decodes base64url text/plain; an html-only message becomes text', async () => {
  global.fetch = jest.fn(() => ok(fixture('gmail-message-full.json'))) as unknown as typeof fetch;
  expect((await gmail.getMessage('tok', '18f0aa')).text).toContain('Totaal € 103,00');
  global.fetch = jest.fn(() => ok(fixture('gmail-message-html.json'))) as unknown as typeof fetch;
  const m = await gmail.getMessage('tok', '18f0bb');
  expect(m.from).toBe('no-reply@coolblue.nl');
  expect(m.text).toContain('Totaal € 103,00');
  expect(m.text).toContain('Sneakers maat 43 € 89,95');
});

test('graph.listHeaders filters on received date and sender, selects the minimal fields', async () => {
  const calls: string[] = [];
  global.fetch = jest.fn((url: string) => { calls.push(url); return ok(fixture('graph-list.json')); }) as unknown as typeof fetch;
  const h = await graph.listHeaders('tok', { since: '2026-06-15', from: ['no-reply@coolblue.nl', '*@klarna.com'] });
  expect(decodeURIComponent(calls[0])).toContain("$filter=receivedDateTime ge 2026-06-15T00:00:00Z and (from/emailAddress/address eq 'no-reply@coolblue.nl' or endswith(from/emailAddress/address,'@klarna.com'))");
  expect(decodeURIComponent(calls[0])).toContain('$select=id,from,subject,receivedDateTime');
  expect(h).toEqual([{ id: 'AAMk1', from: 'no-reply@coolblue.nl', subject: 'Bevestiging van je bestelling', receivedAt: '2026-09-10T18:02:00Z' }]);
});

test('graph.getMessage turns an html body into text', async () => {
  global.fetch = jest.fn(() => ok(fixture('graph-message.json'))) as unknown as typeof fetch;
  expect((await graph.getMessage('tok', 'AAMk1')).text).toContain('Totaal € 103,00');
});

test('a 401 is an auth error (the caller refreshes once)', async () => {
  global.fetch = jest.fn(() => Promise.resolve({ ok: false, status: 401, json: async () => ({}) } as Response)) as unknown as typeof fetch;
  await expect(gmail.profile('tok')).rejects.toBeInstanceOf(MailAuthError);
});

test('htmlToText keeps table rows on one line and decodes entities', () => {
  expect(htmlToText('<table><tr><td>A</td><td>&euro; 1,00</td></tr></table><p>B&amp;C</p>')).toBe('A € 1,00\nB&C');
});

// Mail triage spec §4.1: with the check on, all new mail is listed, minus Gmail's bulk tabs / Outlook's "Other".
test('gmail.listHeaders drops the promotions, social and forums tabs only for allMail', async () => {
  const calls: string[] = [];
  global.fetch = jest.fn((url: string) => { calls.push(url); return ok({ messages: [] }); }) as unknown as typeof fetch;
  await gmail.listHeaders('tok', { since: '2026-09-20', allMail: true, max: 200 });
  expect(decodeURIComponent(calls[0])).toContain('q=after:2026/09/20 -category:promotions -category:social -category:forums');
  await gmail.listHeaders('tok', { since: '2026-09-20', from: ['noreply@bol.com'] });
  expect(decodeURIComponent(calls[1])).not.toContain('category:');
});

// Review A1: the owner's own sent mail, drafts, chats, spam and trash are never triaged.
test('gmail.listHeaders for allMail leaves out sent mail, drafts, chats, spam and trash; the sender listing does not', async () => {
  const calls: string[] = [];
  global.fetch = jest.fn((url: string) => { calls.push(url); return ok({ messages: [] }); }) as unknown as typeof fetch;
  await gmail.listHeaders('tok', { since: '2026-09-20', allMail: true, max: 200 });
  expect(decodeURIComponent(calls[0])).toContain('q=after:2026/09/20 -category:promotions -category:social -category:forums -in:sent -in:drafts -in:chats -in:spam -in:trash');
  await gmail.listHeaders('tok', { since: '2026-09-20', from: ['noreply@bol.com'] });
  expect(decodeURIComponent(calls[1])).not.toContain('in:');
});

test('graph.listHeaders keeps only the Focused inbox for allMail', async () => {
  const calls: string[] = [];
  global.fetch = jest.fn((url: string) => { calls.push(url); return ok({ value: [] }); }) as unknown as typeof fetch;
  await graph.listHeaders('tok', { since: '2026-09-20', allMail: true, max: 200 });
  expect(decodeURIComponent(calls[0])).toContain("$filter=receivedDateTime ge 2026-09-20T00:00:00Z and inferenceClassification eq 'focused'");
  await graph.listHeaders('tok', { since: '2026-09-20', from: ['no-reply@coolblue.nl'] });
  expect(decodeURIComponent(calls[1])).not.toContain('inferenceClassification');
});

// Review A1: /me/messages spans every folder (Sent Items, Drafts, Junk, Deleted Items); allMail reads the inbox only,
// the approved senders' listing keeps every folder so their payment path does not depend on the owner's sorting.
test('graph.listHeaders lists the inbox folder for allMail and every folder for the sender listing', async () => {
  const calls: string[] = [];
  global.fetch = jest.fn((url: string) => { calls.push(url); return ok({ value: [] }); }) as unknown as typeof fetch;
  await graph.listHeaders('tok', { since: '2026-09-20', allMail: true, max: 200 });
  expect(calls[0].startsWith('https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?')).toBe(true);
  await graph.listHeaders('tok', { since: '2026-09-20', from: ['no-reply@coolblue.nl'] });
  expect(calls[1].startsWith('https://graph.microsoft.com/v1.0/me/messages?')).toBe(true);
});

// Review A4: listing cost. Gmail lists ids, then needs one metadata request per id.
test('gmail.listHeaders fetches metadata at most 8 at a time and keeps the listing order', async () => {
  const ids = Array.from({ length: 20 }, (_, i) => ({ id: `id${i}` }));
  let inFlight = 0;
  let peak = 0;
  global.fetch = jest.fn(async (url: string) => {
    if (url.includes('/messages?')) return ok({ messages: ids });
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, 1));
    inFlight--;
    const id = /messages\/([^?]+)\?/.exec(url)![1];
    return ok({ id, internalDate: '0', payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: `${id}@x.nl` }] } });
  }) as unknown as typeof fetch;
  const h = await gmail.listHeaders('tok', { since: '2026-09-20', allMail: true });
  expect(h.map((x) => x.id)).toEqual(ids.map((x) => x.id));
  expect(peak).toBe(8);
});

test('gmail.listHeaders asks the caller which listed ids it already has and fetches no metadata for those', async () => {
  const calls: string[] = [];
  global.fetch = jest.fn((url: string) => { calls.push(url); return url.includes('/messages?') ? ok({ messages: [{ id: 'old' }, { id: '18f0aa' }] }) : ok(fixture('gmail-message-full.json')); }) as unknown as typeof fetch;
  const asked: string[][] = [];
  const h = await gmail.listHeaders('tok', { since: '2026-09-20', allMail: true, skip: async (ids) => { asked.push(ids); return new Set(['old']); } });
  expect(asked).toEqual([['old', '18f0aa']]);
  expect(calls.filter((u) => !u.includes('/messages?'))).toEqual([expect.stringContaining('/messages/18f0aa?format=metadata')]);
  expect(h.map((x) => x.id)).toEqual(['18f0aa']);
});

test('graph.listHeaders leaves out the ids the caller already has', async () => {
  global.fetch = jest.fn(() => ok(fixture('graph-list.json'))) as unknown as typeof fetch;
  const asked: string[][] = [];
  expect(await graph.listHeaders('tok', { since: '2026-09-20', allMail: true, skip: async (ids) => { asked.push(ids); return new Set(['AAMk1']); } })).toEqual([]);
  expect(asked).toEqual([['AAMk1']]);
});
