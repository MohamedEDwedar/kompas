import { syncLine, type SyncPeer, type SyncState } from '../syncStatus';

const at = (min: number) => new Date(Date.UTC(2026, 9, 5, 12, 0) - min * 60_000).toISOString(); // `min` minutes ago
const now = new Date(at(0));
const sara = (o: Partial<SyncPeer> = {}): SyncPeer => ({ name: 'Sara', got: ['b1', 'b2'], openedAt: at(5), wroteAt: null, ...o });
const cas = (o: Partial<SyncPeer> = {}): SyncPeer => sara({ name: 'Cas', ...o });
/** The share file: I sent two batches an hour ago, and the file Sara sent back five minutes ago names both. */
const file: SyncState = { now, manual: true, problem: null, waiting: 0, sent: { ids: ['b1', 'b2'], at: at(60) }, lastSyncAt: at(60), peers: [sara()] };
/** A folder both phones reach by themselves: I wrote ten minutes ago, she eight, and the last sync was two minutes ago. */
const folder: SyncState = { now, manual: false, problem: null, waiting: 0, sent: { ids: [], at: at(10) }, lastSyncAt: at(2), peers: [sara({ got: null, openedAt: null, wroteAt: at(8) })] };

describe('the share file', () => {
  test('synced once her file names what I sent last; the time is when that file was opened here', () => {
    expect(syncLine(file)).toEqual({ kind: 'synced', minutes: 5 });
  });
  test('a file that was made but that nobody confirmed is waiting for her phone, however new it is', () => {
    expect(syncLine({ ...file, lastSyncAt: at(0), sent: { ids: ['b3'], at: at(0) } })).toEqual({ kind: 'waiting', name: 'Sara' });
    expect(syncLine({ ...file, sent: { ids: ['b1', 'b2', 'b3'], at: at(1) } })).toEqual({ kind: 'waiting', name: 'Sara' }); // one part of three is missing
  });
  test('no file from her yet, or one of a version that does not say what it has: waiting', () => {
    expect(syncLine({ ...file, peers: [sara({ got: null, openedAt: null })] })).toEqual({ kind: 'waiting', name: 'Sara' });
    expect(syncLine({ ...file, peers: [sara({ got: null, openedAt: at(1) })] })).toEqual({ kind: 'waiting', name: 'Sara' });
  });
  test('a change since the last file is mine to send, also when nothing was ever sent: it never says that her phone is awaited', () => {
    expect(syncLine({ ...file, waiting: 3 })).toEqual({ kind: 'toSend', n: 3 });
    expect(syncLine({ ...file, waiting: 1, sent: null, lastSyncAt: null, peers: [sara({ got: null, openedAt: null })] })).toEqual({ kind: 'toSend', n: 1 });
  });
  test('nothing ever came from her phone: waiting, also with nothing sent; a sync of my own says nothing about hers', () => {
    const never = sara({ got: null, openedAt: null });
    expect(syncLine({ ...file, sent: null, peers: [never] })).toEqual({ kind: 'waiting', name: 'Sara' });
    expect(syncLine({ ...file, sent: { ids: [], at: at(3) }, peers: [never] })).toEqual({ kind: 'waiting', name: 'Sara' });
    expect(syncLine({ ...file, sent: null, peers: [sara(), cas({ got: null, openedAt: null })] })).toEqual({ kind: 'waiting', name: 'Cas' });
  });
  test('nothing sent and nothing to send: no line', () => {
    expect(syncLine({ ...file, sent: null })).toEqual({ kind: 'none' });
    expect(syncLine({ ...file, sent: { ids: [], at: at(3) } })).toEqual({ kind: 'none' }); // a file with a pairing message only
  });
});

describe('a folder', () => {
  test('synced when her phone wrote after my last upload; the time is that of the last sync', () => {
    expect(syncLine(folder)).toEqual({ kind: 'synced', minutes: 2 });
    expect(syncLine({ ...folder, sent: null })).toEqual({ kind: 'synced', minutes: 2 }); // nothing of mine to wait for
  });
  test('waiting while her phone has not been there since', () => {
    expect(syncLine({ ...folder, peers: [sara({ wroteAt: at(11) })] })).toEqual({ kind: 'waiting', name: 'Sara' });
    expect(syncLine({ ...folder, peers: [sara({ wroteAt: null })] })).toEqual({ kind: 'waiting', name: 'Sara' });
    expect(syncLine({ ...folder, sent: null, peers: [sara({ wroteAt: null })] })).toEqual({ kind: 'waiting', name: 'Sara' }); // she was never there at all
    expect(syncLine({ ...folder, lastSyncAt: null, peers: [sara({ wroteAt: null })] })).toEqual({ kind: 'waiting', name: 'Sara' });
  });
  test('changes that have not left yet are counted; never synced: no line', () => {
    expect(syncLine({ ...folder, waiting: 2 })).toEqual({ kind: 'toSend', n: 2 });
    expect(syncLine({ ...folder, lastSyncAt: null })).toEqual({ kind: 'none' });
  });
});

test('three or more members: the line is about the one furthest behind', () => {
  expect(syncLine({ ...file, peers: [sara(), cas({ openedAt: at(90) })] })).toEqual({ kind: 'synced', minutes: 90 });
  expect(syncLine({ ...file, peers: [sara(), cas({ got: ['b1'], openedAt: at(1) })] })).toEqual({ kind: 'waiting', name: 'Cas' });
  expect(syncLine({ ...file, peers: [sara({ got: [], openedAt: at(20) }), cas({ got: [], openedAt: at(300) })] })).toEqual({ kind: 'waiting', name: 'Cas' });
  expect(syncLine({ ...file, peers: [sara({ got: [], openedAt: at(20) }), cas({ got: null, openedAt: null })] })).toEqual({ kind: 'waiting', name: 'Cas' }); // never heard of
  expect(syncLine({ ...folder, peers: [sara({ wroteAt: at(20) }), cas({ wroteAt: at(300) })] })).toEqual({ kind: 'waiting', name: 'Cas' });
});

test('what needs the owner comes before everything; alone in the household there is no line', () => {
  for (const problem of ['auth', 'folder-gone', 'file'] as const) expect(syncLine({ ...file, waiting: 3, problem })).toEqual({ kind: 'problem', problem });
  expect(syncLine({ ...file, waiting: 3, peers: [] })).toEqual({ kind: 'none' });
});

test('a clock that is a little ahead is now, never below zero', () => {
  expect(syncLine({ ...file, peers: [sara({ openedAt: at(-1) })] })).toEqual({ kind: 'synced', minutes: 0 });
});
