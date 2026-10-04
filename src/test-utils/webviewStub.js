// The real react-native-webview needs a native binary; importing it (the Jumbo host is in the registry's module graph)
// would throw in every test that loads the registry. Tests that drive the WebView mock it themselves.
module.exports = { WebView: () => null };
