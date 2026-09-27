import { realBackupModel } from '../useSettingsDemo';
import type { SettingsSnapshot } from '../useSettingsData';

const NOW = new Date('2026-09-27T12:30:00.000Z');
const snap = (backup: Partial<SettingsSnapshot['backup']>) =>
  ({ backup: { folderUri: 'content://tree/primary%3ADownload%2FKompas', passphraseSet: true, includeImages: false, lastAt: null, lastBytes: null, ...backup } }) as unknown as SettingsSnapshot;

test('the history lists the folder\'s backups, newest first, at most 5', () => {
  const backups = Array.from({ length: 7 }, (_, i) => ({ name: `b${i}`, uri: `u${i}`, bytes: 4_200_000 - i * 100_000, createdAt: new Date(NOW.getTime() - i * 86_400_000).toISOString() }));
  const m = realBackupModel(snap({}), NOW, 'nl', backups);
  expect(m.history).toEqual([
    { label: 'vandaag 14:30', size: '4,2 MB' },
    { label: 'gisteren 14:30', size: '4,1 MB' },
    { label: '25 sep 14:30', size: '4,0 MB' },
    { label: '24 sep 14:30', size: '3,9 MB' },
    { label: '23 sep 14:30', size: '3,8 MB' },
  ]);
  expect(m.folder).toBe('Kompas');
});

test('without a folder listing the history falls back to the last backup this phone made', () => {
  const m = realBackupModel(snap({ lastAt: '2026-09-26T12:00:00.000Z', lastBytes: 4_100_000 }), NOW, 'nl');
  expect(m.history).toEqual([{ label: 'gisteren 14:00', size: '4,1 MB' }]);
});
