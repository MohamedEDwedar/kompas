import { fileNameOf } from '../fileName';

test('the file name of a SAF document URI, decoded', () => {
  expect(fileNameOf('content://com.android.externalstorage.documents/tree/primary%3ADownload%2FKompas/document/primary%3ADownload%2FKompas%2Fmijn%20kompas.enc')).toBe('mijn kompas.enc');
  expect(fileNameOf('file:///data/user/0/nl.kompas.app/cache/DocumentPicker/abc/backup.enc')).toBe('backup.enc');
  expect(fileNameOf('content://x/document/raw%3A%2Fstorage%2Fbad%ZZname.enc')).toBe('bad%ZZname.enc'); // malformed escape: kept as is
});
