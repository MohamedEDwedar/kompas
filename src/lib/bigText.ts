import { PixelRatio } from 'react-native';

// The owner's text size (Android's own setting). The frames are drawn at 100 %; these are the rules for more than that (K-15).

/** From here on two tiles beside each other no longer hold an amount or a name on one line. */
const BIG = 1.3;
export const isBigText = (): boolean => PixelRatio.getFontScale() >= BIG;
/** From here on what stands beside each other in one row goes under each other too: the actions of a banner, two answers, the total of a list. */
export const largeText = (): boolean => PixelRatio.getFontScale() >= 1.5;

/** For an amount: it never breaks inside the number or the currency word. Where larger text does not fit it gets smaller, down to half. At the normal size nothing changes. */
export const onOneLine = (): { numberOfLines?: number; adjustsFontSizeToFit?: boolean; minimumFontScale?: number } =>
  (PixelRatio.getFontScale() > 1 ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5 } : {});
