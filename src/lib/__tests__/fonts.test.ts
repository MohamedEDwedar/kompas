import { FONTS, fontsToLoad } from '../fonts';

// Performance B: Android has the 16 faces embedded (app.json expo-font plugin); web and iOS load them at runtime.
test('the 16 faces the theme names; none loaded at runtime on Android', () => {
  expect(Object.keys(FONTS)).toHaveLength(16);
  for (const f of ['Manrope', 'Fraunces', 'NotoSansArabic', 'NotoNaskhArabic']) for (const w of ['400Regular', '500Medium', '600SemiBold', '700Bold']) expect(FONTS[`${f}_${w}`]).toBeDefined();
  expect(fontsToLoad('android')).toEqual({});
  expect(fontsToLoad('web')).toBe(FONTS);
  expect(fontsToLoad('ios')).toBe(FONTS);
});

// Performance B review: Android embeds the faces (app.json), so its bundle requires none of the TTFs.
test('the Android module carries no font assets', () => {
  const android = require('../fonts.android');
  expect(android.FONTS).toEqual({});
  expect(android.fontsToLoad()).toEqual({});
});
