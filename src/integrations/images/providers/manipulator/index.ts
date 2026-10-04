import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { ImageProcessor } from '../../types';

export const manipulator: ImageProcessor = {
  async normalise(srcUri, { resize, quality }) {
    const ctx = ImageManipulator.manipulate(srcUri); // EXIF orientation is applied on load
    if (resize) ctx.resize(resize);
    const image = await ctx.renderAsync();
    const saved = await image.saveAsync({ compress: quality, format: SaveFormat.JPEG });
    return { uri: saved.uri, width: saved.width, height: saved.height };
  },
};
