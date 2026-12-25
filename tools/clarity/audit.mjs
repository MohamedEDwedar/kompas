// node tools/clarity/audit.mjs names [--lane <area>] [--lang en,nl,ar]
// node tools/clarity/audit.mjs structure | table | i18n
// Run it with KOMPAS_CHROMIUM=<a Chromium binary> where the one Playwright pins is not installed (names, structure, table).
//
//   names      exit 1 and `<lang> <frame> [<rule>] "<text>" -> <hint>` for each banned string not allowed (names-ban.json,
//              names-allow.json). For nl and ar it also prints WARN lines (they never change the exit code): a string a frame shows
//              unchanged from its English, which needsTranslation() thinks is a word or a sentence (see there).
//   structure  exit 1 and one line per broken rule of the frame contract (tab bar, + button, area header, + sheet rows).
//   table      exit 1 and the names-table.json rows that NL / AR do not carry exactly.
//   i18n       i18n/{en,nl,ar}.json values against the same ban list (allow entries match by text, frames ignored).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { menuProblems } from './menu-rules.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const J = (f) => JSON.parse(fs.readFileSync(path.join(here, f), 'utf8'));

/**
 * The ban rules a text breaks in a frame. An allow entry excuses a hit only where its own match covers the span the ban rule
 * matched (ruling F22): an allow entry for "contract" does not excuse "contracts" or a second retired word in the same string.
 * An entry without `frames` applies to every frame; an entry with `frames` only to those frames, and never to app strings
 * (src/test-utils/banHits.ts skips it).
 */
export function matchBan(text, rules, allow, frame) {
  const spans = allow.filter((a) => a.frames == null || a.frames === '*' || a.frames.includes(frame)).flatMap((a) => [...text.matchAll(new RegExp(a.re, 'gi'))].map((m) => [m.index, m.index + m[0].length]));
  const hit = (r) => [...text.matchAll(new RegExp(r.re, 'gi'))].some((m) => !spans.some(([s, e]) => s <= m.index && m.index + m[0].length <= e));
  return rules.filter(hit).map((r) => ({ rule: r.id, hint: r.hint }));
}

const MONTH_OR_DAY = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/g;
const URL_RE = /\bhttps?:\/\/\S*/g;
const ORDINAL = /(?<=\d)(?:st|nd|rd|th)\b/g;
const UNIT = /(?<=\d\s?)(?:(?:MB|kB|GB|ms|s|km|kg|g|l|ml|x)\b|×)/g;

/**
 * Does a string that came out identical to its English source count as an untranslated string?
 * Not when it has no word in it (numbers, amounts, times, dates, ordinals, units), and not when it looks like a brand or a
 * proper name: two or more words that all start with a capital ("Albert Heijn"), a single token with a capital inside or all
 * capitals ("iDEAL", "BasicFit", "ING"), or a version ("Kompas 0.1"). A URL and the app name Kompas are ignored. A single plain capitalised word ("Receipt") and a lower-case
 * phrase ("Fixed cost") do need a translation. Simple on purpose: a miss is a warning the orchestrator reads, never a failure.
 */
export function needsTranslation(text) {
  const rest = text.replace(URL_RE, ' ').replace(/\bKompas\b/g, ' ').replace(MONTH_OR_DAY, ' ').replace(ORDINAL, ' ').replace(UNIT, ' ');
  const tokens = (rest.match(/[\p{L}][\p{L}'’.-]*/gu) ?? []).map((w) => w.replace(/[.'’-]+$/u, '')).filter(Boolean);
  if (!tokens.some((w) => /\p{Script=Latin}/u.test(w))) return false; // numbers, dates, amounts; Arabic script is never English
  if (/\d+\.\d+/.test(text) && tokens.every((w) => /^\p{Lu}/u.test(w))) return false; // Kompas 0.1
  if (!tokens.every((w) => /^\p{Lu}|^\p{Ll}\p{Lu}/u.test(w))) return true;
  if (tokens.length >= 2) return false;
  return !/^\p{Lu}{2,}|\p{Ll}\p{Lu}/u.test(tokens[0]);
}

/** The strings of langTexts that also appear in enTexts (the same frame, in English) and need a translation. */
export function untranslated(enTexts, langTexts) {
  const en = new Set(enTexts);
  return langTexts.filter((t) => en.has(t) && needsTranslation(t));
}

async function openPrototype() {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: process.env.KOMPAS_CHROMIUM || undefined });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(pathToFileURL(path.join(root, 'prototype/kompas.html')).href + '?lang=en#today');
  await page.waitForFunction(() => typeof SCREENS !== 'undefined' && typeof go === 'function');
  return { browser, page, errors };
}

// Every text node of a frame, plus its aria-label, title and placeholder values (hidden text included).
const harvest = ([kind, id]) => {
  closeSheet();
  if (kind === 'screen') go(id, false); else if (kind === 'sheet') openSheet(id); else openDialog(id);
  const el = document.querySelector(kind === 'screen' ? '#s-' + id : '#' + id);
  const out = new Set();
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (['SCRIPT', 'STYLE'].includes(n.parentElement.tagName)) continue;
    const t = n.textContent.trim();
    if (t) out.add(t);
  }
  for (const n of el.querySelectorAll('[aria-label],[title],[placeholder]')) for (const a of ['aria-label', 'title', 'placeholder']) if (n.getAttribute(a)) out.add(n.getAttribute(a).trim());
  return [...out];
};

async function frames(page) {
  return page.evaluate(() => [
    ...SCREENS.flatMap((g) => g[1].map((s) => ['screen', s[0]])),
    ...[...document.querySelectorAll('#sheets > .sheet')].map((s) => ['sheet', s.id]),
    ...[...document.querySelectorAll('#sheets > .dialog')].map((s) => ['dialog', s.id]),
  ]);
}

async function names(args) {
  const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
  const langs = opt('lang', 'en,nl,ar').split(',');
  const lane = opt('lane', null);
  const ban = J('names-ban.json'); const allow = J('names-allow.json'); const map = J('lane-map.json');
  const { browser, page, errors } = await openPrototype();
  let list = await frames(page);
  if (lane) list = list.filter(([kind, id]) => (kind === 'screen' ? map.screens : map.sheets)[id] === lane);
  if (!list.length) { await browser.close(); console.error(`names: no frames in lane '${lane}'; valid lanes: ${[...new Set([...Object.values(map.screens), ...Object.values(map.sheets)])].sort().join(', ')}`); process.exit(2); }
  const hits = [];
  const warns = [];
  const en = new Map();
  await page.evaluate(() => setLang('en')); // the English of every frame: the ban list for en, and the source the nl and ar warnings compare with
  for (const f of list) en.set(f[1], await page.evaluate(harvest, f));
  for (const lang of langs) {
    if (lang !== 'en') await page.evaluate((l) => setLang(l), lang);
    for (const f of list) {
      const texts = lang === 'en' ? en.get(f[1]) : await page.evaluate(harvest, f);
      for (const text of texts) {
        for (const m of matchBan(text, ban[lang], allow, f[1])) hits.push(`${lang} ${f[1]} [${m.rule}] "${text.slice(0, 90)}" -> ${m.hint}`);
      }
      if (lang !== 'en') for (const text of untranslated(en.get(f[1]), texts)) warns.push(`WARN ${lang} ${f[1]} "${text.slice(0, 90)}" is the same as its English`);
    }
  }
  await browser.close();
  if (errors.length) hits.push(...errors.map((e) => `PAGE ERROR ${e}`));
  console.log(hits.join('\n') || 'names: clean');
  if (warns.length) console.log(warns.join('\n'));
  console.log(`${hits.length} finding(s) in ${list.length} frame(s), ${warns.length} warning(s)`);
  process.exit(hits.length ? 1 : 0);
}

async function structure() {
  const { browser, page, errors } = await openPrototype();
  const problems = await page.evaluate((src) => {
    const menuRules = (0, eval)(`(${src})`);
    const p = [];
    const ROOTS = ['today', 'today-setup', 'today-payday', 'today-negative', 'today-nopayday', 'today-outstanding-unknown', 'today-consent-soon', 'today-consent-expired', 'today-shared', 'today-shared-owe', 'today-shared-even', 'today-shared-question', 'money', 'plan', 'plan-empty', 'agenda', 'agenda-empty', 'agenda-shared', 'shopping', 'shopping-empty'];
    const FAB = ROOTS.filter((id) => !id.startsWith('shopping'));
    const TABS = ['today', 'money', 'plan', 'agenda', 'shopping'];
    const ids = [...document.querySelectorAll('section.screen')].map((s) => s.id.slice(2));
    const listed = SCREENS.flatMap((g) => g[1].map((s) => s[0]));
    for (const id of ids) if (!listed.includes(id)) p.push(`${id}: a frame that SCREENS does not list`);
    for (const id of listed) if (!ids.includes(id)) p.push(`${id}: listed in SCREENS but no frame`);
    for (const s of document.querySelectorAll('section.screen')) {
      const id = s.id.slice(2);
      if (!s.classList.contains('no-tabs') && !TABS.includes(s.dataset.tab)) p.push(`${id}: data-tab "${s.dataset.tab}" is not an area`);
      const area = s.querySelector(':scope > .header.area');
      if (ROOTS.includes(id)) {
        if (!area) { p.push(`${id}: area root without .header.area`); continue; }
        const menu = area.querySelector('.icon-btn.menu[aria-label="Menu"]');
        if (!menu || !(menu.getAttribute('onclick') || '').includes("openSheet('sh-menu')")) p.push(`${id}: header has no Menu button that opens sh-menu`);
        else if (area.querySelector('.profile') && !(menu.compareDocumentPosition(area.querySelector('.profile')) & Node.DOCUMENT_POSITION_FOLLOWING)) p.push(`${id}: Menu button is not before the profile button`);
        if (!area.querySelector('.profile[aria-label="Settings"]')) p.push(`${id}: header has no profile button`);
        if (!area.querySelector('[aria-label^="Inbox"]')) p.push(`${id}: header has no Inbox button`);
        if (!area.querySelector('[aria-label="Assistant"]')) p.push(`${id}: header has no Assistant button`);
      } else if (area) p.push(`${id}: .header.area on a frame that is not an area root`);
      if (FAB.includes(id) !== (s.dataset.fab === '1')) p.push(`${id}: data-fab should be ${FAB.includes(id) ? '"1"' : 'absent'}`);
      if (s.querySelector('.brandbar')) p.push(`${id}: still has the brand bar`);
      if (!ROOTS.includes(id) && s.querySelector('.icon-btn.menu,[onclick*="sh-menu"]')) p.push(`${id}: Menu button on a frame that is not an area root`);
    }
    const tabs = [...document.querySelectorAll('#tabbar [data-tab]')].map((b) => b.dataset.tab);
    if (tabs.join() !== TABS.join()) p.push(`tab bar is ${tabs.join()}, expected ${TABS.join()}`);
    if (document.querySelector('#tabbar .fab-slot')) p.push('tab bar still has the centre slot');
    if (!document.querySelector('#fab-plus')) p.push('no #fab-plus');
    const menuRows = [...document.querySelectorAll('#sh-menu .drawer-row[data-screen]')].map((b) => b.dataset.screen);
    const MENU = ['transactions', 'money-changed', 'plan-income', 'plan-fixed', 'plan-liabilities', 'plan-budgets', 'plan-savings', 'sharing-split', 'plan-wishlist', 'insights-groceries', 'stores', 'settings-sources', 'settings-sharing'];
    p.push(...menuRules(document));
    if (document.querySelector('#sh-menu')) {
      if (menuRows.join() !== MENU.join()) p.push(`sh-menu rows are ${menuRows.join()}, expected ${MENU.join()}`);
      if (document.querySelector('#sh-menu [aria-expanded], #sh-menu .chev, #sh-menu [hidden]')) p.push('sh-menu has a collapsible part (aria-expanded, .chev or [hidden])');
      for (const r of menuRows) {
        if (TABS.includes(r) || ['inbox', 'chat', 'settings'].includes(r)) p.push(`sh-menu row "${r}" is reached from the tab bar or header`);
        if (!ids.includes(r)) p.push(`sh-menu row "${r}" names no frame`);
      }
    }
    for (const [id, n] of [['sh-plus', 6], ['sh-plus-plan', 2]]) {
      const rows = document.querySelectorAll(`#${id} .row`).length;
      if (rows !== n) p.push(`${id}: ${rows} rows, expected ${n}`);
    }
    return p;
  }, menuProblems.toString());
  await browser.close();
  const all = [...problems, ...errors.map((e) => `PAGE ERROR ${e}`)];
  console.log(all.join('\n') || 'structure: clean');
  process.exit(all.length ? 1 : 0);
}

async function table() {
  const { browser, page, errors } = await openPrototype();
  const rows = J('names-table.json');
  const bad = await page.evaluate((rs) => rs.filter((r) => (NL[r.en] ?? r.en) !== r.nl || (AR[r.en] ?? r.en) !== r.ar).map((r) => `${r.en}: NL ${NL[r.en] ?? '(none)'} / AR ${AR[r.en] ?? '(none)'}`), rows);
  await browser.close();
  const all = [...bad, ...errors.map((e) => `PAGE ERROR ${e}`)];
  console.log(all.join('\n') || `table: all ${rows.length} rows present`);
  process.exit(all.length ? 1 : 0);
}

function i18n() {
  const ban = J('names-ban.json'); const allow = J('names-allow.json');
  const hits = [];
  for (const lang of ['en', 'nl', 'ar']) {
    const strings = JSON.parse(fs.readFileSync(path.join(root, `i18n/${lang}.json`), 'utf8'));
    for (const [id, text] of Object.entries(strings)) {
      for (const m of matchBan(String(text), ban[lang], allow.map((a) => ({ ...a, frames: '*' })), '*')) hits.push(`${lang} ${id} [${m.rule}] "${String(text).slice(0, 90)}" -> ${m.hint}`);
    }
  }
  console.log(hits.join('\n') || 'i18n: clean');
  console.log(`${hits.length} finding(s)`);
  process.exit(hits.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...args] = process.argv.slice(2);
  ({ names, structure, table, i18n }[cmd] ?? (() => { console.error('usage: audit.mjs names|structure|table|i18n'); process.exit(2); }))(args);
}
