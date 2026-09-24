#!/usr/bin/env node
// Extracts design/tokens.json, design/strings.json and design/screens.json from the prototype parts.
// Reproducible: node tools/design-sync/extract.mjs   (run after python prototype/build.py)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const P = n => fs.readFileSync(path.join(root, 'prototype/parts', n), 'utf8');
const out = path.join(root, 'design'); fs.mkdirSync(out, { recursive: true });
const generated = new Date().toISOString();

// ---------- tokens from 1-head.html ----------
const css = P('1-head.html');
const block = (start) => { const i = css.indexOf(start); const j = css.indexOf('}', i); return css.slice(i + start.length, j); };
const vars = (txt) => Object.fromEntries([...txt.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
const light = vars(block(':root, .phone[data-app-theme="light"] {'));
const dark = vars(block('.phone[data-app-theme="dark"] {'));
const base = vars(block('\n:root {'));
const tokens = { $schema: 'https://tr.designtokens.org/format/', generated, source: 'prototype/parts/1-head.html', color: {}, category: {}, font: {}, space: {}, radius: {}, size: {}, text: {}, effect: {}, duration: {} };
// Font families come from the :root font tokens; a text style that names var(--font-display) is a display style.
const fam = v => ((v || '').match(/"([^"]+)"/) || [])[1] || (v || '').split(',')[0].trim();
for (const [k, key] of [['sans', 'font-family'], ['display', 'font-display'], ['sans-ar', 'font-family-ar'], ['display-ar', 'font-display-ar']]) if (base[key]) tokens.font[k] = { $type: 'fontFamily', $value: fam(base[key]), $extensions: { stack: base[key], css: `var(--${key})` } };
for (const [k, v] of Object.entries(light)) {
  if (k === 'color-action' || k.startsWith('shadow-')) continue;
  if (k.startsWith('color-')) tokens.color[k.slice(6)] = { $type: 'color', $value: v, $extensions: { modes: { light: v, dark: dark[k] || v }, css: `var(--${k})` } };
  if (k.startsWith('cat-')) tokens.category[k.slice(4)] = { $type: 'color', $value: v, $extensions: { modes: { light: v, dark: dark[k] || v }, css: `var(--${k})` } };
}
for (const [k, v] of Object.entries(base)) {
  for (const grp of ['space', 'radius', 'size']) if (k.startsWith(grp + '-')) tokens[grp][k.slice(grp.length + 1)] = { $type: 'dimension', $value: v, $extensions: { css: `var(--${k})` } };
  if (k.startsWith('dur-')) tokens.duration[k.slice(4)] = { $type: 'duration', $value: v, $extensions: { css: `var(--${k})`, reducedMotion: '0ms' } };
}
const weight = { 400: 400, 500: 500, 600: 600, 700: 700 };
for (const m of css.matchAll(/\.t-([\w-]+)\{font:(\d+) (\d+)px\/(\d+)px[^}]*?\}/g)) {
  const rule = m[0]; const ls = (rule.match(/letter-spacing:(-?[\d.]+)em/) || [])[1];
  const display = /var\(--font-display\)/.test(rule);
  tokens.text[m[1]] = { $type: 'typography', $value: { fontFamily: fam(base[display ? 'font-display' : 'font-family']), fontFamilyArabic: fam(base[display ? 'font-display-ar' : 'font-family-ar']), role: display ? 'display' : 'sans', fontWeight: weight[m[2]] || +m[2], fontSize: m[3] + 'px', lineHeight: m[4] + 'px', letterSpacing: ls ? (Math.round(+ls * +m[3] * 100) / 100) + 'px' : 'normal' } };
}
const parseShadow = s => { const parts = []; let depth = 0, cur = ''; for (const ch of s) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch; } parts.push(cur); return parts.map(p => { const color = (p.match(/rgba?\([^)]*\)/) || [])[0]; const n = p.replace(/rgba?\([^)]*\)/, '').trim().split(/\s+/); return { offsetX: n[0], offsetY: n[1], blur: n[2] || '0', spread: n[3] || '0px', color }; }); };
for (const k of ['shadow-card', 'shadow-button', 'shadow-fab', 'shadow-sheet', 'shadow-knob']) if (light[k]) tokens.effect[k.slice(7)] = { $type: 'shadow', $value: parseShadow(light[k]), $extensions: { dark: dark[k] ? parseShadow(dark[k]) : undefined } };
const hero = css.match(/\.hero\{[^}]*box-shadow:([^;}]+)/); if (hero) tokens.effect.hero = { $type: 'shadow', $value: parseShadow(hero[1]) };
fs.writeFileSync(path.join(out, 'tokens.json'), JSON.stringify(tokens, null, 2) + '\n');

// ---------- strings from 8-ar, 9-i18n, 10-extra-i18n ----------
const slice = (src, start, end) => { const i = src.indexOf(start); if (i < 0) throw new Error('missing ' + start); const j = src.indexOf(end, i); return src.slice(i, j + end.length); };
const js = [
  slice(P('8-ar.html'), 'const AR = {', '\n};'), slice(P('8-ar.html'), 'const AR_CATS = {', '};'), slice(P('8-ar.html'), 'const AR_MONTHS = {', '};'), slice(P('8-ar.html'), 'const AR_RULES = [', '\n];'),
  slice(P('9-i18n.html'), 'const EN = {', '\n};'), slice(P('9-i18n.html'), 'const CATS = {', '};'), slice(P('9-i18n.html'), 'const MONTHS = {', '};'), slice(P('9-i18n.html'), 'const RULES = [', '\n];'),
  slice(P('10-extra-i18n.html'), 'Object.assign(EN, {', '\n});'), slice(P('10-extra-i18n.html'), 'RULES.push(', ');'), slice(P('10-extra-i18n.html'), 'Object.assign(AR, {', '\n});'), slice(P('10-extra-i18n.html'), 'AR_RULES.push(', ');'),
].join('\n');
const ctx = {}; vm.createContext(ctx); vm.runInContext(js + '\nthis.EN = EN; this.AR = AR; this.RULES = RULES; this.AR_RULES = AR_RULES; this.MONTHS = MONTHS; this.AR_MONTHS = AR_MONTHS;', ctx);
const slug = s => s.toLowerCase().replace(/€/g, 'eur').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'str';
const strings = {};
// EN ∪ AR: a string the prototype leaves untranslated in English (Plan, Inbox, Chat, …) still needs its
// Arabic entry; en is null for those so the app falls back to the Dutch value / the token rules.
//
// review fix-round-1 (task-3): dedup used to keep a counter PER BASE SLUG ("e-mail" -> 1, 2, 3, ...) and
// append it blindly — but two DIFFERENT source strings can independently slug to the same counter-shaped
// id ("E-mail" collides case-insensitively with "e-mail" and gets bumped to "e-mail-2"; "E-mail · 2"
// slugs to "e-mail-2" on its OWN, naturally, with no collision recorded against it) and silently
// overwrote the same `strings[id]` key — "E-mail" (matching the prototype's hub row exactly, incl. its
// correct AR translation) was lost entirely, which is why the hub row fell back to the unrelated
// lowercase "e-mail" id. Checking against the actual `strings` object being built (not a separate
// per-base counter) guarantees every distinct NL source string keeps its own id — no silent overwrite,
// regardless of processing order or what any other string's natural slug happens to be.
//
// The counter suffix itself ("-2", "-3", ...) is still assigned in ENCOUNTER order (which source string
// the dict literal happens to declare first), same as it always has been — this file has 7 pre-existing
// pure-case collisions like this one (inkomen/Inkomen, totaal/Totaal, per-kwartaal/Per kwartaal, anders/
// Anders, kant-en-klaar/Kant-en-klaar, huishouden/Huishouden, e-mail/E-mail): checked, and which variant
// currently holds the bare id is NOT consistent (sometimes the capitalised form won it, sometimes the
// lowercase one) — a "sort case variants alphabetically" rule would be genuinely deterministic, but it
// would silently reassign 4 of those 7 (inkomen, totaal, per-kwartaal, anders) to ids other screens
// already read, well outside this task's scope. Encounter-order suffixing is exactly as stable as it's
// always been for those 7 — not a new category of fragility — and src/i18n/__tests__/i18n.test.ts pins
// the one pair this task actually needs ('e-mail' / 'e-mail-2') so a future prototype edit that reorders
// them fails a test immediately instead of silently drifting.
for (const nl of [...new Set([...Object.keys(ctx.EN), ...Object.keys(ctx.AR)])]) {
  let id = slug(nl);
  if (strings[id] && strings[id].nl !== nl) { let n = 2; while (strings[id + '-' + n]) n++; id += '-' + n; }
  strings[id] = { nl, en: ctx.EN[nl] === undefined ? null : ctx.EN[nl], ar: ctx.AR[nl] === undefined ? null : ctx.AR[nl] };
}
const patterns = ctx.RULES.map((r, i) => ({ source: r[0].toString(), en: typeof r[1] === 'string' ? r[1] : '(function)', ar: ctx.AR_RULES[i] ? (typeof ctx.AR_RULES[i][1] === 'string' ? ctx.AR_RULES[i][1] : '(function)') : null }));
const missingAr = Object.values(strings).filter(v => v.ar === null).length;
fs.writeFileSync(path.join(out, 'strings.json'), JSON.stringify({ generated, source: 'prototype/parts/8-ar.html, 9-i18n.html, 10-extra-i18n.html', note: 'Keys are stable slugs of the Dutch source string. Numbers and dates keep Dutch formatting in every language; Arabic wraps amounts in LRI/PDI isolates at render time.', count: Object.keys(strings).length, missingAr, strings, patterns, months: { en: ctx.MONTHS, ar: ctx.AR_MONTHS } }, null, 2) + '\n');

// ---------- screens manifest from 7-js + 7b ----------
const s7 = slice(P('7-js.html'), 'const SCREENS = [', '\n];');
const s7b = P('7b-extra-js.html').split('\n').filter(l => l.startsWith('SCREENS[')).join('\n');
const c2 = {}; vm.createContext(c2); vm.runInContext(s7 + '\n' + s7b + '\nthis.SCREENS = SCREENS;', c2);
const comps = {}; for (const f of ['2-shell.html', '3-scan-plan.html', '4-insights-settings.html', '4b-extra-screens.html', '4c-extra-screens.html']) for (const m of P(f).matchAll(/id="s-([\w-]+)"[^>]*data-component="([^"]+)"/g)) comps[m[1]] = m[2];
const sheets = [...P('5-sheets.html').matchAll(/id="(sh-[\w-]+)"[^>]*data-component="([^"]+)"/g), ...P('5b-extra-sheets.html').matchAll(/id="(sh-[\w-]+)"[^>]*data-component="([^"]+)"/g)].map(m => ({ id: m[1], component: m[2], file: `reference/en/${m[1]}.png` }));
const dialogs = [...P('5b-extra-sheets.html').matchAll(/id="(dlg-[\w-]+)"/g)].map(m => ({ id: m[1], component: 'Dialog', file: `reference/en/${m[1]}.png` }));
const manifest = { generated, size: { width: 412, height: 915 }, languages: ['en', 'nl', 'ar'], screens: c2.SCREENS.flatMap(g => g[1].map(s => ({ id: s[0], label: s[1], group: g[0], component: comps[s[0]] || null, files: { en: `reference/en/${s[0]}.png`, nl: `reference/nl/${s[0]}.png`, ar: `reference/ar/${s[0]}.png` } }))), sheets, dialogs, dark: ['today', 'plan', 'insights', 'transactions', 'settings'].map(id => `reference/en-dark/${id}.png`) };
fs.writeFileSync(path.join(out, 'screens.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`tokens: ${Object.keys(tokens.color).length} colours, ${Object.keys(tokens.category).length} categories, ${Object.keys(tokens.space).length + Object.keys(tokens.radius).length + Object.keys(tokens.size).length} dimensions, ${Object.keys(tokens.text).length} text, ${Object.keys(tokens.effect).length} effects`);
console.log(`strings: ${Object.keys(strings).length} (${missingAr} without Arabic), patterns: ${patterns.length}`);
console.log(`screens: ${manifest.screens.length}, sheets: ${sheets.length}, dialogs: ${dialogs.length}`);
