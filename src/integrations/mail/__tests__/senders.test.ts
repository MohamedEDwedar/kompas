import { makeTestDb } from '@/data/__tests__/testDb';
import { listSenders, upsertSender } from '@/data/repos/mail';
import { blockSender, confirmSender, discoverSenders, displayNameFor, matchesSender, proposalsFrom, seedSenders } from '../senders';
import type { MailProvider } from '../types';
import { listSenders as listQueue } from '@/data/repos/senders';

// Phase 6c Task 4 (§25.3): an allow-list seeded with Dutch shops, BNPL providers and billers; unknown senders with
// order-like subjects are proposed (headers only), never read until the owner confirms them.
test('patterns: exact address, or *@domain including sub-domains', () => {
  expect(matchesSender('noreply@bol.com', 'NoReply@bol.com')).toBe(true);
  expect(matchesSender('*@klarna.com', 'no-reply@mail.klarna.com')).toBe(true);
  expect(matchesSender('*@klarna.com', 'klarna.com@evil.example')).toBe(false);
  expect(matchesSender('*@klarna.com', 'x@notklarna.com')).toBe(false);
});

const headers = [
  { id: '1', from: 'noreply@bol.com', subject: 'Je bestelling 12345', receivedAt: '2026-09-11T09:00:00Z' },
  { id: '2', from: 'no-reply@thuisbezorgd.nl', subject: 'Bestelbevestiging #88213', receivedAt: '2026-09-09T18:00:00Z' },
  { id: '4', from: 'no-reply@thuisbezorgd.nl', subject: 'Bestelbevestiging #88100', receivedAt: '2026-09-02T18:00:00Z' },
  { id: '3', from: 'news@zalando.nl', subject: 'Nieuwe collectie', receivedAt: '2026-09-09T08:00:00Z' },
];

test('discovery proposes unknown senders with order-like subjects only, newest sample first', () => {
  expect(proposalsFrom(headers, ['noreply@bol.com'])).toEqual([{ addressPattern: 'no-reply@thuisbezorgd.nl', displayName: 'Thuisbezorgd', sampleSubject: 'Bestelbevestiging #88213', sampleDate: '2026-09-09', messageCount: 2 }]);
  expect(displayNameFor('noreply@bol.com')).toBe('bol.com');
  expect(displayNameFor('info@mail.hema.nl')).toBe('Hema');
});

test('seeding is idempotent; discovery stores proposals; a blocked sender is never proposed again', async () => {
  const { db } = makeTestDb();
  await seedSenders(db, 1);
  await seedSenders(db, 1);
  const seeded = await listSenders(db, 'active');
  expect(seeded.length).toBe(20);
  expect(seeded.find((s) => s.addressPattern === '*@klarna.com')?.kindHint).toBe('bnpl');
  // Thuisbezorgd is seeded (active), so only the unknown HEMA order is proposed.
  const withHema = [...headers, { id: '5', from: 'orders@hema.nl', subject: 'Bedankt voor je bestelling', receivedAt: '2026-09-10T10:00:00Z' }];
  const provider = { listHeaders: jest.fn(async () => withHema) } as unknown as MailProvider;
  expect(await discoverSenders(db, provider, 'tok', 1, '2026-06-15')).toBe(1);
  const [p] = await listSenders(db, 'proposed');
  expect(p).toMatchObject({ displayName: 'Hema', messageCount: 1, sampleSubject: 'Bedankt voor je bestelling', sampleDate: '2026-09-10' });
  await blockSender(db, p.id);
  expect(await discoverSenders(db, provider, 'tok', 1, '2026-06-15')).toBe(0);
  await upsertSender(db, { addressPattern: 'x@y.nl', displayName: 'Y', kindHint: null, status: 'proposed', seeded: 0 }, '');
  expect((await listSenders(db, 'proposed')).map((s) => s.displayName)).toEqual(['Y']);
});

// Review A1: the owner's own order-like mail (a forwarded receipt, a sent invoice) never proposes the owner.
test("discovery never proposes the mailbox's own address", async () => {
  const { db } = makeTestDb();
  const own = [{ id: '6', from: 'jan@gmail.com', subject: 'Fwd: je bestelling', receivedAt: '2026-09-10T10:00:00Z' }];
  const provider = { listHeaders: jest.fn(async () => own) } as unknown as MailProvider;
  expect(await discoverSenders(db, provider, 'tok', 1, '2026-06-15', 'jan@gmail.com')).toBe(0);
  expect(await listSenders(db, 'proposed')).toEqual([]);
});

// Plan → Te bevestigen → E-mail on real data: the proposals, with address, sample subject and date.
test('proposed senders feed the confirm queue; confirming makes a sender active', async () => {
  const { db } = makeTestDb();
  const id = await upsertSender(db, { addressPattern: 'orders@hema.nl', displayName: 'Hema', kindHint: null, status: 'proposed', seeded: 0, sampleSubject: 'Bedankt voor je bestelling', sampleDate: '2026-09-10', messageCount: 2 }, '');
  expect(await listQueue(db, false)).toEqual([{ id, name: 'Hema', avatarKey: 'overig', initials: 'HE', meta: "orders@hema.nl · 'Bedankt voor je bestelling' · 10 sep", ordersRead: 2 }]);
  expect(await confirmSender(db, id)).toEqual({ parsed: 0 });
  expect((await listSenders(db, 'active')).map((s) => s.displayName)).toEqual(['Hema']);
});
