import { eq } from 'drizzle-orm';
import { getDb, type Db } from '@/data/db';
import { shareHousehold } from '@/data/schema';
import { getHousehold } from '../../repo';
import { CarrierFolderGone, type Carrier } from '../types';
import { driveApi } from './api';
import { requestPick } from './picker';

export type DriveDeps = {
  fetch: typeof fetch;
  /** `refresh`: the API said 401, get a new access token. */
  token(refresh?: boolean): Promise<string>;
  pickFolder(): Promise<{ id: string }>;
  /** Where the shared folder's id is kept; defaults to share_household.carrierConfig of `db` (the open database). */
  folder?: { get(): Promise<string | null>; set(id: string): Promise<void> };
  db?: Db;
};
export type DriveCarrier = Carrier & {
  createFolder(name: string): Promise<{ id: string }>;
  shareFolder(id: string, email: string): Promise<void>;
  /** Shows the Picker (which grants this install the folder) and keeps the pick. */
  pickAndUse(): Promise<{ id: string }>;
};

/** The folder id lives in carrierConfig as `{ "folderId": ... }`: an id, never a token. */
function householdFolder(getDbNow: () => Db) {
  return {
    async get() {
      const h = await getHousehold(getDbNow());
      try { return (JSON.parse(h?.carrierConfig ?? '{}') as { folderId?: string }).folderId ?? null; } catch { return null; }
    },
    async set(id: string) {
      const db = getDbNow();
      const h = await getHousehold(db);
      if (!h) return;
      const cfg = { ...(JSON.parse(h.carrierConfig ?? '{}') as object), folderId: id };
      await db.update(shareHousehold).set({ carrierConfig: JSON.stringify(cfg) }).where(eq(shareHousehold.id, h.id));
    },
  };
}

export function createDriveCarrier(deps: Partial<DriveDeps> = {}): DriveCarrier {
  // oauth is required lazily: it pulls expo-auth-session, which the registry's module graph should not load.
  const getToken = deps.token ?? ((refresh?: boolean) => (require('../oauth') as typeof import('../oauth')).token('drive', refresh));
  const api = driveApi({ fetch: deps.fetch ?? ((...a) => globalThis.fetch(...a)), token: getToken });
  const store = deps.folder ?? householdFolder(() => deps.db ?? getDb());
  const pickFolder = deps.pickFolder ?? (async () => requestPick(await getToken()));
  /** The folder id; none yet means the user has to pick one, which is what "gone" tells the screens. */
  const folder = async () => (await store.get()) ?? Promise.reject(new CarrierFolderGone('no folder chosen'));

  return {
    id: 'drive',
    async createFolder(name) {
      const id = await api.createFolder(name);
      await store.set(id);
      return { id };
    },
    shareFolder: (id, email) => api.share(id, email),
    async pickAndUse() {
      const { id } = await pickFolder();
      await store.set(id);
      return { id };
    },
    async put(name, bytes) {
      const f = await folder();
      await api.checkFolder(f); // an upload into a trashed folder would succeed silently
      await api.upload(f, name, bytes, await api.idOf(f, name));
    },
    async list(prefix, since) {
      const f = await folder();
      await api.checkFolder(f);
      return (await api.children(f, prefix, since)).map((x) => ({ name: x.name, modified: x.modifiedTime }));
    },
    async get(name) {
      const f = await folder();
      const id = await api.idOf(f, name);
      if (!id) throw new Error('not found');
      return api.download(id);
    },
    async remove(name) {
      const f = await folder();
      const id = await api.idOf(f, name);
      if (id) await api.remove(id);
    },
  };
}

/** What the registry builds. */
export const driveCarrier = (db?: Db): DriveCarrier => createDriveCarrier({ db });
