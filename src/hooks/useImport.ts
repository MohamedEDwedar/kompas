import { useCallback, useRef, useState } from 'react';
import { filePicker } from '@/platform/registry';
import type { PickedFile } from '@/platform/types';
import { useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { importStatementFiles, type ImportProgress } from '@/services/import/importCamt';
import { invalidate } from './queryKeys';

// Settings → Import outside demo: pick one or more statements (CAMT.053 or MT940, or a ZIP of them; any type, since file managers
// rarely know .sta or .940), import them and let every screen refetch.
export function useImport(): { progress: ImportProgress | null; pick(): Promise<void> } {
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const client = useQueryClient();
  const running = useRef(false); // a second tap while a run is in flight is ignored (two imports at once)
  const pick = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      let files: PickedFile[];
      try {
        files = await filePicker().pickMany({});
      } catch {
        setProgress({ stage: 'error', code: 'read', summary: { files: [], accounts: [], newCount: 0, dupCount: 0 } });
        return;
      }
      if (!files.length) return;
      try {
        await importStatementFiles(getDb(), files, setProgress);
      } catch {
        setProgress({ stage: 'error', code: 'malformed', summary: { files: [], accounts: [], newCount: 0, dupCount: 0 } });
      }
      await invalidate(client, 'import');
    } finally {
      running.current = false;
    }
  }, [client]);
  return { progress, pick };
}
