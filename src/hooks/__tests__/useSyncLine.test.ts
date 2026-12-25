import type { SyncLine } from '@/sharing/syncStatus';
import { syncLineView } from '../useSyncLine';

// The words of the line under the balance and in Settings → Household (kompas-ui-spec.md §5.56).
const now = new Date('2026-10-04T10:00:00.000Z');
const o = { now, others: ['Sara'], sentAt: '2026-10-03T19:14:00.000Z', carrier: 'Google Drive' };
const say = (line: SyncLine, over: Partial<typeof o> = {}, lang: 'en' | 'nl' | 'ar' = 'en') => syncLineView(line, { ...o, ...over }, lang);

test('what waits here has a Send; with more members it waits for the others', () => {
  expect(say({ kind: 'toSend', n: 12 })).toEqual({ text: '12 changes are waiting for ⁨Sara⁩.', send: true });
  expect(say({ kind: 'toSend', n: 1 })).toEqual({ text: '1 change is waiting for ⁨Sara⁩.', send: true });
  expect(say({ kind: 'toSend', n: 3 }, { others: ['Sara', 'Cas'] })).toEqual({ text: '3 changes are waiting for ⁨the others⁩.', send: true });
});

test('sent and not confirmed: whose phone it waits for, and when the last file was made; none made, none named', () => {
  expect(say({ kind: 'waiting', name: 'Sara' })).toEqual({ text: "Waiting for ⁨Sara⁩'s phone", end: 'last file yesterday 21:14' });
  expect(say({ kind: 'waiting', name: 'Sara' }, { sentAt: undefined })).toEqual({ text: "Waiting for ⁨Sara⁩'s phone" });
  expect(say({ kind: 'waiting', name: 'Sara' }, {}, 'nl')).toEqual({ text: 'Wachten op de telefoon van ⁨Sara⁩', end: 'laatste bestand gisteren 21:14' });
});

test('synced: now, minutes, hours, then the day', () => {
  const at = (minutes: number) => say({ kind: 'synced', minutes })?.text;
  expect([at(0), at(1), at(59), at(60), at(23 * 60 + 59), at(24 * 60)]).toEqual(['Synced just now', 'Synced 1 min ago', 'Synced 59 min ago', 'Synced 1 h ago', 'Synced 23 h ago', 'Synced on 3 Oct']);
  expect([say({ kind: 'synced', minutes: 5 }, {}, 'nl')?.text, say({ kind: 'synced', minutes: 180 }, {}, 'nl')?.text]).toEqual(['5 min geleden gesynchroniseerd', '3 uur geleden gesynchroniseerd']);
  expect(say({ kind: 'synced', minutes: 180 }, {}, 'ar')?.text).toMatch(/٣ ساعات/);
});

test('a problem says what it is, as the banners of Settings do; nothing to say is no line', () => {
  expect(say({ kind: 'problem', problem: 'file' })).toEqual({ text: "⁨Sara⁩'s last file could not be opened." });
  expect(say({ kind: 'problem', problem: 'file' }, { others: ['Sara', 'Cas'] })).toEqual({ text: "A member's last file could not be opened." });
  expect(say({ kind: 'problem', problem: 'auth' })).toEqual({ text: 'Google Drive needs you to sign in again.' });
  expect(say({ kind: 'problem', problem: 'folder-gone' })).toEqual({ text: 'The shared folder is gone.' });
  expect(say({ kind: 'none' })).toBeNull();
});
