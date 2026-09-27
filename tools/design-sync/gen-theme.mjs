#!/usr/bin/env node
// Generates the app theme from design/tokens.json. Nobody types a hex value by hand.
//   node tools/design-sync/gen-theme.mjs            → writes theme/tokens.ts and theme/tokens.css
//   node tools/design-sync/gen-theme.mjs --check    → exits 1 when the generated files are stale (use in CI)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tokens = JSON.parse(fs.readFileSync(path.join(root, 'design/tokens.json'), 'utf8'));
const outDir = path.join(root, 'theme');
const check = process.argv.includes('--check');

const px = v => parseFloat(String(v).replace('px', ''));
const hexToRgba = v => v; // colours stay as authored (hex or rgba())

// ---- TypeScript (React Native / web) ----
let ts = `// GENERATED from design/tokens.json on ${tokens.generated}. Do not edit; run: node tools/design-sync/gen-theme.mjs\n`;
ts += `export type ThemeName = 'light' | 'dark';\n\n`;
for (const grp of ['color', 'category']) {
  ts += `export const ${grp} = {\n`;
  for (const mode of ['light', 'dark']) {
    ts += `  ${mode}: {\n`;
    for (const [k, v] of Object.entries(tokens[grp])) ts += `    '${k}': '${hexToRgba(v.$extensions.modes[mode])}',\n`;
    ts += `  },\n`;
  }
  ts += `} as const;\n\n`;
}
for (const grp of ['space', 'radius', 'size']) {
  ts += `export const ${grp} = {\n`;
  for (const [k, v] of Object.entries(tokens[grp])) ts += `  '${k}': ${px(v.$value)},\n`;
  ts += `} as const;\n\n`;
}
// Motion durations in ms (the prototype's --dur-*; its prefers-reduced-motion block sets every one to 0).
ts += `export const dur = {
`;
for (const [k, v] of Object.entries(tokens.duration ?? {})) ts += `  '${k}': ${parseFloat(v.$value)},
`;
ts += `} as const;

`;
const F = tokens.font || {};
ts += `export const font = { family: '${F.sans?.$value || 'IBM Plex Sans'}', familyArabic: '${F['sans-ar']?.$value || 'IBM Plex Sans Arabic'}', display: '${F.display?.$value || F.sans?.$value || 'IBM Plex Sans'}', displayArabic: '${F['display-ar']?.$value || F['sans-ar']?.$value || 'IBM Plex Sans Arabic'}' } as const;\n\n`;
ts += `export const text = {\n`;
// role: 'display' styles are set in font.display (Fraunces) — kompas-ui-spec.md §2.2 — the rest in font.family.
for (const [k, v] of Object.entries(tokens.text)) ts += `  '${k}': { fontSize: ${px(v.$value.fontSize)}, lineHeight: ${px(v.$value.lineHeight)}, fontWeight: '${v.$value.fontWeight}' as const, letterSpacing: ${v.$value.letterSpacing === 'normal' ? 0 : px(v.$value.letterSpacing)}, role: '${v.$value.role === 'display' ? 'display' : 'sans'}' as const },\n`;
ts += `} as const;\n\n`;
// Shadows per theme, like colours: light is the token's $value, dark its $extensions.dark (extract.mjs keeps the
// prototype's [data-theme="dark"] shadows there); a token with no dark variant uses the light one in both.
const layers = ls => JSON.stringify(ls.map(s => ({ x: px(s.offsetX), y: px(s.offsetY), blur: px(s.blur), spread: px(s.spread), color: s.color })));
ts += `export const shadow = {\n`;
for (const mode of ['light', 'dark']) {
  ts += `  ${mode}: {\n`;
  for (const [k, v] of Object.entries(tokens.effect)) ts += `    '${k}': ${layers(mode === 'dark' ? v.$extensions?.dark ?? v.$value : v.$value)},\n`;
  ts += `  },\n`;
}
ts += `} as const;\n`;

// ---- CSS custom properties (same names as the prototype) ----
let css = `/* GENERATED from design/tokens.json on ${tokens.generated}. Do not edit. */\n:root, [data-theme="light"] {\n`;
for (const grp of ['color', 'category']) for (const [k, v] of Object.entries(tokens[grp])) css += `  --${grp === 'color' ? 'color' : 'cat'}-${k}: ${v.$extensions.modes.light};\n`;
for (const grp of ['space', 'radius', 'size']) for (const [k, v] of Object.entries(tokens[grp])) css += `  --${grp}-${k}: ${v.$value};\n`;
for (const [k, v] of Object.entries(tokens.duration ?? {})) css += `  --dur-${k}: ${v.$value};\n`;
css += `}\n[data-theme="dark"] {\n`;
for (const grp of ['color', 'category']) for (const [k, v] of Object.entries(tokens[grp])) css += `  --${grp === 'color' ? 'color' : 'cat'}-${k}: ${v.$extensions.modes.dark};\n`;
css += `}\n`;
for (const [k, v] of Object.entries(tokens.text)) css += `.t-${k} { font: ${v.$value.fontWeight} ${v.$value.fontSize}/${v.$value.lineHeight} "${v.$value.fontFamily}", "${v.$value.fontFamilyArabic}", ${v.$value.role === 'display' ? 'serif' : 'sans-serif'}; letter-spacing: ${v.$value.letterSpacing}; font-variant-numeric: tabular-nums lining-nums; }\n`;

const files = { 'tokens.ts': ts, 'tokens.css': css };
let stale = false;
for (const [name, content] of Object.entries(files)) {
  const file = path.join(outDir, name);
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : null; // CRLF checkouts compare equal
  const same = current !== null && current.replace(/on .* Do not edit/, '') === content.replace(/on .* Do not edit/, '');
  if (check) { if (!same) { console.error(`stale: theme/${name} differs from design/tokens.json`); stale = true; } }
  else { fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(file, content); console.log(`wrote theme/${name}`); }
}
if (check) { console.log(stale ? 'theme is stale' : 'theme is in sync'); process.exit(stale ? 1 : 0); }
