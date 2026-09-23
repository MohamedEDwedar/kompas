// Third-party brand colours the WebView login placeholder mimics (each store's own page chrome), not
// Kompas design tokens — task-5-brief.md: "these are third-party brand colours, not Kompas tokens".
// tools/design-sync/check-drift.mjs's hex-literal scan whitelists any line marked
// `eslint-disable-line design`, same convention ScanCamera.tsx uses for the camera chrome's literals.
// prototype/parts/4-insights-settings.html:191-201 (Screen/WebViewLogin) only ever renders Jumbo.
export interface StoreBrand {
  name: string;
  color: string;
  fg: string;
}

export const STORE_BRANDS: Record<string, StoreBrand> = {
  jumbo: {
    name: 'Jumbo',
    color: '#EEB717', // eslint-disable-line design
    fg: '#222222', // eslint-disable-line design
  },
};

// Phase 7 supplies the real per-store login URLs and the redirect interception that ends the WebView
// login (task-5-brief.md); every source maps to about:blank until then.
export const STORE_LOGIN_URL: Record<string, string> = {
  jumbo: 'about:blank',
};
