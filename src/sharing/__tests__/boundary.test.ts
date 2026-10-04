import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const BANNED = ['googleapis.com', 'graph.microsoft.com', 'login.microsoftonline.com', 'accounts.google.com', 'drive.google.com', 'docs.google.com/picker', 'react-native-zeroconf', 'react-native-tcp-socket'];
const ALLOWED_DIR = /(^|\/)(src\/sharing\/carriers|src\/integrations|__tests__|src\/test-utils)\//;
const CARRIER_IMPORT = /from\s+['"][^'"]*sharing\/carriers\/(?!registry\b|types\b)[a-z0-9-]+[\/'"]/;

/** The offending paths among `files` ({ path relative to the repo, text }); feature code reaches carriers through registry.ts only. */
export function violations(files: { rel: string; text: string }[]): string[] {
  return files.filter(({ rel, text }) => !ALLOWED_DIR.test(rel) && (BANNED.some((b) => text.includes(b)) || CARRIER_IMPORT.test(text))).map((f) => f.rel);
}

function walk(dir: string): { rel: string; text: string }[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    return /\.(ts|tsx)$/.test(e.name) ? [{ rel: path.relative(ROOT, p).split(path.sep).join('/'), text: fs.readFileSync(p, 'utf8') }] : [];
  });
}

test('no feature code names a carrier host or imports a carrier except through the registry', () => {
  expect(violations([...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'app'))])).toEqual([]);
});

test('the check flags a provider URL or a carrier import in a feature path', () => {
  expect(violations([{ rel: 'src/screens/X.tsx', text: "fetch('https://www.googleapis.com/drive/v3')" }])).toEqual(['src/screens/X.tsx']);
  expect(violations([{ rel: 'app/y.tsx', text: "import { fileCarrier } from '@/sharing/carriers/file';" }])).toEqual(['app/y.tsx']);
  expect(violations([{ rel: 'app/y.tsx', text: "import { registry } from '@/sharing/carriers/registry';" }])).toEqual([]);
  expect(violations([{ rel: 'src/integrations/drive/a.ts', text: 'drive.google.com' }])).toEqual([]);
  expect(violations([{ rel: 'src/screens/X.tsx', text: "require('react-native-tcp-socket')" }])).toEqual(['src/screens/X.tsx']);
});
