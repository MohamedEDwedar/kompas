import { PixelRatio } from 'react-native';

/** Text at one and a half times its size or more (Android's own setting goes to 200 %): what stands beside each other then goes under each other. */
export const largeText = (): boolean => PixelRatio.getFontScale() >= 1.5;
