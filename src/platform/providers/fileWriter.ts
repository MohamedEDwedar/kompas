import { Directory, File, Paths } from 'expo-file-system';
import type { FileWriter } from '../types';

const cacheDir = (dir: string) => {
  const d = new Directory(Paths.cache, dir);
  if (!d.exists) d.create({ intermediates: true });
  return d;
};

export const fileWriter: FileWriter = {
  writeCache(dir, name, bytes) {
    const file = new File(cacheDir(dir), name);
    file.write(bytes);
    return file.uri;
  },
  // From the bytes, not File.copy: on Android that returns before the copy exists, and the caller reads it at once.
  async copyToCache(dir, name, uri) {
    const src = new File(uri);
    const copy = new File(cacheDir(dir), name);
    copy.write(await src.bytes());
    return { uri: copy.uri, name: src.name };
  },
};
