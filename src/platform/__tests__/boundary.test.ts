import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';

// AGENTS.md section 6: Expo platform modules are imported only by adapters under src/platform/providers/, and
// Platform.OS is read only in src/platform/ or in the layout allowlist. Today's offenders are listed with the reason;
// Task 12 migrates the callers and shrinks the list. A new offender fails; so does a stale entry (shrink it).
const EXPO = /['"](expo-(clipboard|document-picker|linking|updates|sharing|background-task|task-manager|camera|intent-launcher|notifications|battery|file-system))['"]/;
const PLATFORM = /\bPlatform\.(OS|select)\b/;
const LAYOUT = 'rendering only';

const expoAllow: Record<string, string> = {
  'src/hooks/useBackup.ts': 'migrate: FilePicker (Task 12)',
  'src/hooks/useBankConnect.ts': 'migrate: UrlOpener (Task 12)',
  'src/hooks/useDiagnostics.ts': 'migrate: Clipboard (Task 12)',
  'src/hooks/useImport.ts': 'migrate: FilePicker (Task 12)',
  'src/hooks/useReceiptWrites.ts': 'expo-file-system: image store adapter (images task)',
  'src/hooks/useScan.ts': 'migrate: CameraAccess (Task 12)',
  'src/integrations/receipts/capture.ts': 'expo-file-system: image store adapter (images task)',
  'src/integrations/receipts/vision.ts': 'expo-file-system: image store adapter (images task)',
  'src/integrations/secrets/largeSecret.ts': 'expo-file-system: secrets adapter',
  'src/lib/logStore.ts': 'migrate: FileSharer (Task 12)',
  'src/platform/battery.ts': 'move under providers/ with the notifications task',
  'src/platform/notifications.ts': 'move under providers/ with the notifications task',
  'src/platform/share.ts': 'move under providers/ (incoming share)',
  'src/screens/ScanCamera.tsx': 'migrate: CameraAccess (Task 12)',
  'src/screens/settings/Ai.tsx': 'migrate: Clipboard (Task 12)',
  'src/screens/settings/Language.tsx': 'migrate: AppReload (Task 12)',
  'src/services/background/task.ts': 'migrate: BackgroundTasks (Task 12)',
  'src/services/backup/platform.ts': 'expo-file-system + AppReload (backup adapter, Task 12)',
  'src/services/import/importCamt.ts': 'migrate: FileReader (Task 12)',
};
const platformAllow: Record<string, string> = {
  'src/components/AppProviders.tsx': LAYOUT,
  'src/components/DbGate.tsx': 'migrate: runtime.isWeb (Task 12)',
  'src/components/Dialog.tsx': LAYOUT,
  'src/components/LogViewer.tsx': LAYOUT,
  'src/components/Sheet.tsx': LAYOUT,
  'src/components/Table.tsx': LAYOUT,
  'src/components/sheets/Menu.tsx': LAYOUT,
  'src/hooks/useBackup.ts': 'migrate: capabilities.backup (Task 12)',
  'src/hooks/useScan.ts': 'migrate: capabilities.camera (Task 12)',
  'src/hooks/useToday.ts': 'migrate: runtime.isWeb (Task 12)',
  'src/integrations/receipts/providers/jumbo/Host.tsx': 'adapter (the Jumbo WebView host)',
  'src/lib/a11yFocus.ts': LAYOUT,
  'src/lib/fonts.ts': LAYOUT,
  'src/screens/settings/Diagnostics.tsx': 'migrate: capabilities (Task 12)',
  'src/screens/settings/Language.tsx': 'migrate: runtime.isWeb (Task 12)',
  'src/screens/settings/WebViewLogin.tsx': 'migrate: capabilities.webViewLogin (Task 12)',
  'src/services/background/task.ts': 'migrate: BackgroundTasks (Task 12)',
  'src/state/session.ts': 'migrate: runtime.isWeb (Task 12)',
};

const files = execFileSync('git', ['ls-files', '--', 'src', 'app'], { encoding: 'utf8' })
  .split('\n').filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__') && !f.endsWith('.d.ts'));
const code = (f: string) => readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l));
const offenders = (re: RegExp, skip: (f: string) => boolean) => files.filter((f) => !skip(f) && code(f).some((l) => re.test(l))).sort();

test('Expo platform modules are imported only by adapters (plus the listed offenders)', () => {
  // An integration's own adapters (src/integrations/<module>/providers/) are adapters too (AGENTS.md §6).
  const adapter = (f: string) => f.startsWith('src/platform/providers/') || /^src\/integrations\/[^/]+\/providers\//.test(f);
  expect(offenders(EXPO, adapter)).toEqual(Object.keys(expoAllow).sort());
});

test('Platform.OS / Platform.select are read only in src/platform/ and the layout allowlist', () => {
  expect(offenders(PLATFORM, (f) => f.startsWith('src/platform/'))).toEqual(Object.keys(platformAllow).sort());
});
