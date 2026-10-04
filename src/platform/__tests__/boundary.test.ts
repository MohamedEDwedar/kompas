import { readdirSync, readFileSync } from 'fs';

// AGENTS.md section 6: Expo platform modules are imported only by adapters under src/platform/providers/, and
// Platform.OS is read only in src/platform/ or in the layout allowlist. The Expo allowlist is empty; the layout allowlist
// below is for Platform.OS in rendering code. A new offender fails; so does a stale entry (shrink it).
const EXPO = /['"](expo-(clipboard|document-picker|linking|updates|sharing|background-task|task-manager|camera|intent-launcher|notifications|battery|file-system))['"]/;
const PLATFORM = /\bPlatform\.(OS|select)\b/;
const LAYOUT = 'rendering only';

const platformAllow: Record<string, string> = {
  'src/components/AppProviders.tsx': LAYOUT,
  'src/components/Dialog.tsx': LAYOUT,
  'src/components/LogViewer.tsx': LAYOUT,
  'src/components/Sheet.tsx': LAYOUT,
  'src/components/Table.tsx': LAYOUT,
  'src/components/sheets/Menu.tsx': LAYOUT,
  'src/integrations/receipts/providers/jumbo/Host.tsx': 'adapter (the Jumbo WebView host)',
  'src/lib/a11yFocus.ts': LAYOUT,
  'src/lib/fonts.ts': LAYOUT,
};

// A directory walk, not `git ls-files`: a process spawned at module load can fail with `spawn UNKNOWN` on Windows when the
// machine is short of process headroom (30 jest workers beside other runs), and src/ and app/ hold no ignored files, so
// the two lists are the same.
const walk = (dir: string) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((f) => `${dir}/${f.replace(/\\/g, '/')}`);
const files = [...walk('src'), ...walk('app')].filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__') && !f.endsWith('.d.ts'));
const code = (f: string) => readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l));
const offenders = (re: RegExp, skip: (f: string) => boolean) => files.filter((f) => !skip(f) && code(f).some((l) => re.test(l))).sort();

test('Expo platform modules are imported only by adapters ', () => {
  // An integration's own adapters (src/integrations/<module>/providers/) are adapters too (AGENTS.md §6).
  const adapter = (f: string) => f.startsWith('src/platform/providers/') || /^src\/integrations\/[^/]+\/providers\//.test(f);
  expect(offenders(EXPO, adapter)).toEqual([]);
});

test('Platform.OS / Platform.select are read only in src/platform/ and the layout allowlist', () => {
  expect(offenders(PLATFORM, (f) => f.startsWith('src/platform/'))).toEqual(Object.keys(platformAllow).sort());
});
