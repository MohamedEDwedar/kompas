import { makeTestDb } from '@/data/__tests__/testDb';
import { alerts } from '@/data/schema';
import { listInboxPage } from '../alerts';
import { inboxKindsOf, PAYMENT_KINDS, QUESTION_KINDS } from '@/hooks/useInbox';

// A1/A3 final fix: the Inbox filter is part of the query, so a match on page 2 is found without loading page 1 first.
test('the Payments filter returns a match that sits on the second page of read rows', async () => {
  const { db } = makeTestDb();
  const now = new Date('2026-10-04T08:00:00Z');
  const at = (i: number) => new Date(now.getTime() - (i + 1) * 60_000).toISOString();
  // 60 newer read "recorded" rows, then one older read payment row: unfiltered it is on page 2.
  const recorded = Array.from({ length: 60 }, (_, i) => ({ kind: 'leak_summary', severity: 'info', dedupeKey: `r${i}`, payloadJson: '{}', createdAt: at(i), acknowledgedAt: at(i) }));
  await db.insert(alerts).values([...recorded, { kind: 'commitment_due', severity: 'info', dedupeKey: 'p1', payloadJson: '{}', createdAt: at(70), acknowledgedAt: at(70) }]);
  const first = await listInboxPage(db, now, null);
  expect(first.read.some((r) => r.kind === 'commitment_due')).toBe(false);
  const filtered = await listInboxPage(db, now, null, false, inboxKindsOf('payments'));
  expect(filtered.read.map((r) => r.kind)).toEqual(['commitment_due']);
  expect([...PAYMENT_KINDS]).toContain('commitment_due');
  // The missing payment asks a question (C10): it is filtered with the questions, not the payments.
  expect([...QUESTION_KINDS]).toContain('commitment_missing');
  expect([...PAYMENT_KINDS]).not.toContain('commitment_missing');
  const rec = await listInboxPage(db, now, null, false, inboxKindsOf('recorded'));
  expect(rec.read.every((r) => r.kind === 'leak_summary')).toBe(true);
});
