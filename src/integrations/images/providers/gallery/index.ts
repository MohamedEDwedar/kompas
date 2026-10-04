import * as ImagePicker from 'expo-image-picker';
import type { ImageSource } from '../../types';

export const gallery: ImageSource = {
  async pickFromGallery() {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (res.canceled || !res.assets.length) return null;
    const a = res.assets[0];
    return { uri: a.uri, width: a.width, height: a.height };
  },
};
