import { useCallback, useRef, useState } from 'react';
import { filePicker } from '@/platform/registry';
import type { PickedFile } from '@/platform/types';
import { useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { importStatementFiles, type ImportProgress } from '@/services/import/importStatements';
import { log } from '@/lib/log';
import { afterAlertInputChange } from './usePlanWrites';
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
    setProgress(null); // a second batch starts from the steps again, not from the last summary
    const failed = (code: 'read' | 'malformed') => setProgress({ stage: 'error', code, summary: { files: [], accounts: [], newCount: 0, dupCount: 0 } });
    try {
      let files: PickedFile[];
      try {
        files = await filePicker().pickMany({});
      } catch {
        return failed('read');
      }
      if (!files.length) return;
      // The service ends every failure it knows in an error stage; anything it did not catch must not leave "reading" on screen.
      try {
        await importStatementFiles(getDb(), files, setProgress);
      } catch (e) {
        log.error('import failed', e);
        failed('malformed');
      }
      // New figures move what is said of them, the reminder of a wish first (Clarity C7): the next sync can be a day away. The import has worked all the same.
      await afterAlertInputChange(getDb()).catch((e) => log.warn('import: alerts failed', e instanceof Error ? e.name : 'Error'));
      await invalidate(client, 'import');
    } finally {
      running.current = false;
    }
  }, [client]);
  return { progress, pick };
}
