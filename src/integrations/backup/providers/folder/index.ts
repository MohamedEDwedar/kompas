import { Directory, File } from 'expo-file-system';
import type { BackupStore } from '../../types';

// The folder the owner picked (Android's folder picker); the destination handle is its uri.
export const folderStore: BackupStore = {
  async pickDestination() {
    try {
      return (await Directory.pickDirectoryAsync()).uri;
    } catch {
      return null; // the owner closed the picker
    }
  },
  async list(dest) {
    return new Directory(dest).list().flatMap((e) => (e instanceof File ? [{ name: e.name, ref: e.uri, bytes: e.size ?? 0, modifiedAt: e.modificationTime ?? null }] : []));
  },
  async write(dest, name, bytes) {
    const file = new Directory(dest).createFile(name, 'application/octet-stream');
    file.write(bytes);
    return file.uri;
  },
  read: (ref) => new File(ref).bytes(),
  async delete(ref) { new File(ref).delete(); },
};
