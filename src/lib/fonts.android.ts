// Performance B review: Android has the 16 faces embedded by the expo-font plugin (app.json), so nothing is required
// as a Metro asset here (src/lib/fonts.ts keeps them for web and iOS).
export const FONTS: Record<string, number> = {};
export function fontsToLoad(): Record<string, number> { return {}; }
