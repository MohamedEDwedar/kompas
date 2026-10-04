import * as DocumentPicker from 'expo-document-picker';
import type { FilePicker, PickedFile } from '../types';

async function run(o: { types?: string[] }, multiple: boolean): Promise<PickedFile[]> {
  const res = await DocumentPicker.getDocumentAsync({ ...(multiple && { multiple }), type: o.types ?? '*/*', copyToCacheDirectory: true });
  return res.canceled ? [] : res.assets.map((a) => ({ uri: a.uri, name: a.name }));
}

export const filePicker: FilePicker = {
  pick: async (o) => (await run(o, false))[0] ?? null,
  pickMany: (o) => run(o, true),
};
