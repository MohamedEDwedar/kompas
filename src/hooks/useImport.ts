import { useCallback, useState } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import { useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { importCamtFiles, type ImportProgress } from '@/services/import/importCamt';
import { invalidate } from './queryKeys';

// Settings → Import outside demo: pick one or more statements (CAMT.053 or MT940, or a ZIP of them; any type, since file managers
// rarely know .sta or .940), import them and let every screen refetch.
export function useImport(): { progress: ImportProgress | null; pick(): Promise<void> } {
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const client = useQueryClient();
  const pick = useCallback(async () => {
    let res: DocumentPicker.DocumentPickerResult;
    try {
      res = await DocumentPicker.getDocumentAsync({ multiple: true, type: '*/*', copyToCacheDirectory: true });
    } catch {
      setProgress({ stage: 'error', code: 'read', summary: { files: [], accounts: [], newCount: 0, dupCount: 0 } });
      return;
    }
    if (res.canceled || !res.assets.length) return;
    await importCamtFiles(getDb(), res.assets.map((a) => ({ uri: a.uri, name: a.name })), setProgress);
    await invalidate(client, 'import');
  }, [client]);
  return { progress, pick };
}
