const { getDefaultConfig } = require('expo/metro-config');
const config = getDefaultConfig(__dirname);
config.resolver.sourceExts.push('sql');
config.resolver.assetExts.push('wasm');
// expo-sqlite on web needs SharedArrayBuffer → cross-origin isolation headers on the dev server
config.server.enhanceMiddleware = (middleware) => (req, res, next) => {
  res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  return middleware(req, res, next);
};
// Performance B: modules are evaluated where they are first used, not all at start (Expo's default is off).
const baseTransformOptions = config.transformer.getTransformOptions;
config.transformer.getTransformOptions = async (...args) => {
  const options = await baseTransformOptions(...args);
  return { ...options, transform: { ...options.transform, inlineRequires: true } };
};
module.exports = config;
