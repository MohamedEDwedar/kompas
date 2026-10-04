import { File } from 'expo-file-system';
import type { FileReader } from '../types';

export const fileReader: FileReader = {
  readText: (uri) => new File(uri).text(),
  readBytes: (uri) => new File(uri).bytes(),
};
