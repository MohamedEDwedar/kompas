import { Directory, File, Paths } from 'expo-file-system';

/** The downloaded price file and when it was last asked for (two files: the text, and its ISO time). */
export interface FileStore {
  read(): Promise<{ text: string; fetchedAt: string } | null>;
  write(text: string, fetchedAt: string): Promise<void>;
  /** The same file was asked for again: only the time. */
  touch(fetchedAt: string): Promise<void>;
}

export const documentFileStore = (): FileStore => {
  const dir = () => new Directory(Paths.document, 'prices');
  const file = () => new File(Paths.document, 'prices', 'checkjebon.json');
  const stamp = () => new File(Paths.document, 'prices', 'checkjebon.at');
  return {
    async read() {
      if (!file().exists || !stamp().exists) return null;
      return { text: await file().text(), fetchedAt: (await stamp().text()).trim() };
    },
    async write(text, fetchedAt) {
      if (!dir().exists) dir().create({ intermediates: true });
      file().write(text);
      stamp().write(fetchedAt);
    },
    async touch(fetchedAt) { stamp().write(fetchedAt); },
  };
};
