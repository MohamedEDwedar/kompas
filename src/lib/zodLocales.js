// Performance B: zod's classic entry re-exports all 257 locales (`export * as locales`) and Metro does not tree-shake.
// metro.config.js resolves that index here: the app uses zod's default English messages only.
export { default as en } from '../../node_modules/zod/v4/locales/en.js';
