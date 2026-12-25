import type { Db } from '@/data/db';
import { setSetting } from '@/data/repos/settings';
import { getTaskConfig } from '@/integrations/model';

/**
 * Test support: the owner turned the translation of incoming texts on, on the page that names the model that is set up now, and a
 * test worked with it. Written as it is stored, so a test that reads a database of an older version can leave a part of it out.
 */
export async function switchOn(db: Db, engine: 'model' | 'google' = 'model'): Promise<void> {
  const c = await getTaskConfig(db, 'translate');
  await setSetting(db, 'translate.mode', 'mine');
  await setSetting(db, 'translate.engine', engine);
  await setSetting(db, 'translate.consent', c ? `${c.providerId}|${c.baseUrl}` : 'none');
  if (c) await setSetting(db, 'translate.modelState', { who: [c.providerId, c.model, c.baseUrl].join('|'), state: 'works', status: null });
}
