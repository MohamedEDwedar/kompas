// Performance B: the Android bundle carries exactly the 16 font files the theme uses and no zod locale but English.
// Usage: node tools/bundle-check.mjs   (~2 min; writes to a temp dir)
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'kompas-bundle-'));
execSync(`npx expo export -p android --no-bytecode --dump-assetmap --output-dir "${out}"`, { stdio: 'inherit' });
const assetmap = JSON.parse(fs.readFileSync(path.join(out, 'assetmap.json'), 'utf8'));
// The icon font (MaterialSymbols_400Regular, one file) is not a theme face.
const fonts = Object.values(assetmap).filter((a) => a.type === 'ttf' && !a.name.startsWith('MaterialSymbols')).map((a) => a.name).sort();
const jsDir = path.join(out, '_expo', 'static', 'js', 'android');
const bundle = fs.readdirSync(jsDir).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(jsDir, f), 'utf8')).join('\n');
const otherLocale = bundle.includes('Eingabe: erwartet'); // zod's German locale (ASCII: the bundle escapes the ü)
const mb = (Buffer.byteLength(bundle) / 1e6).toFixed(2);
console.log(`fonts: ${fonts.length} (${fonts.join(', ')})\nzod non-English locales: ${otherLocale ? 'present' : 'absent'}\nJS bundle: ${mb} MB`);
if (fonts.length !== 16 || otherLocale) process.exit(1);
