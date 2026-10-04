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
  copyToCache(dir, name, uri) {
    const src = new File(uri);
    const copy = new File(cacheDir(dir), name);
    src.copy(copy);
    return { uri: copy.uri, name: src.name };
  },
};
