import type { Carrier } from '../types';
import { graph, type GraphDeps } from './api';

const FOLDER = 'Kompas household';
const seg = (path: string) => path.split('/').map(encodeURIComponent).join('/');
const shareId = (link: string) => 'u!' + btoa(link).replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-');

export interface OneDriveDeps extends GraphDeps {
  /** Graph path of the household folder when already known (persisted by the caller after createFolder/openShared). */
  base?: string;
  onBase?(base: string): void;
}

/**
 * OneDrive over Files.ReadWrite (AppFolder cannot be shared). The creator owns the folder; a joiner reaches it through the
 * sharing link (`/shares/{id}/driveItem`). Files are addressed by path under the folder, so `members/<id>/x.kch` just works.
 */
export function createOneDriveCarrier(d: OneDriveDeps): Carrier & {
  createFolder(): Promise<string>;
  shareFolder(email: string): Promise<string>;
  openShared(link: string): Promise<void>;
} {
  let base = d.base;
  const setBase = (b: string) => { base = b; d.onBase?.(b); };
  const root = () => {
    if (!base) throw new Error('No OneDrive folder yet: createFolder or openShared first');
    return base;
  };
  const folderId = () => root().replace('/me/drive/items/', '');
  const post = (path: string, body: unknown) =>
    graph(d, path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) as Promise<Response>;

  return {
    id: 'onedrive',

    async createFolder() {
      const r = await post('/me/drive/root/children', { name: FOLDER, folder: {}, '@microsoft.graph.conflictBehavior': 'rename' });
      const { id } = (await r.json()) as { id: string };
      setBase(`/me/drive/items/${id}`);
      return id;
    },

    /** Grants the member edit access and returns the link to hand them in the invite. */
    async shareFolder(email) {
      const id = folderId();
      await post(`/me/drive/items/${id}/invite`, { recipients: [{ email }], requireSignIn: true, sendInvitation: false, roles: ['write'] });
      const r = await post(`/me/drive/items/${id}/createLink`, { type: 'edit', scope: 'users' });
      return ((await r.json()) as { link: { webUrl: string } }).link.webUrl;
    },

    async openShared(link) {
      const b = `/shares/${shareId(link)}/driveItem`;
      await graph(d, b);
      setBase(b);
    },

    async put(name, bytes) {
      await graph(d, `${root()}:/${seg(name)}:/content`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer });
    },

    async list(prefix, since) {
      const i = prefix.lastIndexOf('/');
      const dir = i < 0 ? '' : prefix.slice(0, i);
      const part = prefix.slice(i + 1);
      const out: { name: string; modified: string }[] = [];
      let url: string | null = `${root()}${dir ? `:/${seg(dir)}:` : ''}/children?$select=name,lastModifiedDateTime,file&$top=200`;
      while (url) {
        const r = await graph(d, url, {}, { notFound: 'null' });
        if (!r) {
          // A missing member directory is just empty; a missing folder is gone.
          if (dir) await graph(d, root());
          return out;
        }
        const page = (await r.json()) as { value: { name: string; lastModifiedDateTime: string; file?: unknown }[]; '@odata.nextLink'?: string };
        for (const f of page.value)
          if (f.file && f.name.startsWith(part) && (!since || f.lastModifiedDateTime > since)) out.push({ name: dir ? `${dir}/${f.name}` : f.name, modified: f.lastModifiedDateTime });
        url = page['@odata.nextLink'] ?? null;
      }
      return out;
    },

    async get(name) {
      const r = (await graph(d, `${root()}:/${seg(name)}:/content`)) as Response;
      return new Uint8Array(await r.arrayBuffer());
    },

    async remove(name) {
      await graph(d, `${root()}:/${seg(name)}`, { method: 'DELETE' });
    },
  };
}
