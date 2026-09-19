import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';

// Baselines live next to the prototype references so the same PNGs are the source of truth:
//   design/reference/<lang>/<id>.png   ← produced from the prototype (tools/design-sync/README.md)
// Playwright expects <snapshotDir>/<lang>/<id>.png via the snapshotPathTemplate below.
export default defineConfig({
  testDir: path.join(__dirname, 'tests'),
  snapshotDir: path.resolve(__dirname, '../../design/reference'),
  snapshotPathTemplate: '{snapshotDir}/{arg}{ext}',
  fullyParallel: true,
  reporter: [['list'], ['html', { open: 'never', outputFolder: path.resolve(__dirname, '../../design/visual-report') }]],
  use: {
    baseURL: process.env.KOMPAS_APP_URL || 'http://localhost:8081',
    ...devices['Pixel 7'],
    viewport: { width: 412, height: 915 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
    launchOptions: { args: ['--disable-lcd-text'] }, // references are captured with the same flag (capture-run.mjs)
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 412, height: 915 }, deviceScaleFactor: 1 } }],
});
