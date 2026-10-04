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
const path = require('path');
// Agent worktrees live inside the repo (.claude/worktrees/, git-ignored): never bundle or watch their copies of the app.
config.resolver.blockList = [...[].concat(config.resolver.blockList ?? []), /[\\/]\.claude[\\/]worktrees[\\/].*/];
const zodLocales = path.resolve(__dirname, 'src/lib/zodLocales.js');
const baseResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  // zod's classic, core and mini entries each re-export the locales index (ESM and CommonJS builds).
  if (/^\.\.\/locales\/index\.c?js$/.test(moduleName) && /[\\/]zod[\\/]v4[\\/](classic|core|mini)[\\/]/.test(context.originModulePath)) return { type: 'sourceFile', filePath: zodLocales };
  return (baseResolve ?? context.resolveRequest)(context, moduleName, platform);
};
module.exports = config;
