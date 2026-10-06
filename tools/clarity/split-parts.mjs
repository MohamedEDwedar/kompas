// Splits the prototype's screen and sheet parts into one file per area (tools/clarity/lane-map.json), so area lanes
// edit different files. Run once: node tools/clarity/split-parts.mjs
// Atomic: every input is parsed and the whole split is computed before any file is written or removed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SCREEN_OPEN = /^ {6}<section\b[^>]*\bid="s-([a-z0-9-]+)"/;
export const SCREEN_CLOSE = /^ {6}<\/section>\s*$/;
export const SHEET_OPEN = /^ {8}<div class="(?:sheet|dialog)[^"]*" id="((?:sh|dlg)-[a-z0-9-]+)"/;
export const SHEET_CLOSE = /^ {8}<\/div>\s*$/;

const oneLine = (line) => {
  const opens = (line.match(/<div\b/g) ?? []).length;
  const closes = (line.match(/<\/div>/g) ?? []).length;
  return opens > 0 && opens === closes && /<\/div>\s*$/.test(line);
};

/** Pull the top-level blocks out of a part. A block's leading comments and blank lines travel with it. */
export function extractBlocks(text, open, close, take = () => true) {
  const rest = [];
  const blocks = [];
  let pre = [];
  let cur = null;
  let inComment = false;
  const settle = (b) => { if (take(b.id)) blocks.push({ id: b.id, text: b.lines.join('\n') }); else rest.push(...b.lines); };
  for (const line of text.split('\n')) {
    if (cur) {
      cur.lines.push(line);
      if (close.test(line)) { settle(cur); cur = null; }
      continue;
    }
    const m = inComment ? null : open.exec(line);
    if (m) {
      cur = { id: m[1], lines: [...pre, line] };
      pre = [];
      if (oneLine(line)) { settle(cur); cur = null; }
      continue;
    }
    const startsComment = /^\s*<!--/.test(line);
    if (inComment || startsComment || /^\s*$/.test(line)) {
      pre.push(line);
      if (inComment || startsComment) inComment = !/-->\s*$/.test(line);
      continue;
    }
    rest.push(...pre, line);
    pre = [];
  }
  if (cur) throw new Error(`block ${cur.id} is never closed`);
  rest.push(...pre);
  return { blocks, rest: rest.join('\n') };
}

const SCREEN_AREAS = ['today', 'money', 'plan', 'agenda', 'shopping', 'assist', 'settings'];
const SHEET_AREAS = ['shell', ...SCREEN_AREAS];

function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const parts = path.resolve(here, '../../prototype/parts');
  const map = JSON.parse(fs.readFileSync(path.join(here, 'lane-map.json'), 'utf8'));
  const out = { screens: Object.fromEntries(SCREEN_AREAS.map((a) => [a, []])), sheets: Object.fromEntries(SHEET_AREAS.map((a) => [a, []])) };
  const areaOf = (kind, id) => {
    const a = map[kind][id];
    if (!a) throw new Error(`lane-map.json has no area for ${kind.slice(0, -1)} "${id}": add it`);
    if (!out[kind][a]) throw new Error(`lane-map.json maps ${kind.slice(0, -1)} "${id}" to an unknown area "${a}"`);
    return a;
  };
  const writes = []; // [file, newText] for parts that stay; [file, null] for parts that go
  const run = (file, open, close, kind, take, keepRest) => {
    const p = path.join(parts, file);
    const { blocks, rest } = extractBlocks(fs.readFileSync(p, 'utf8'), open, close, take);
    for (const b of blocks) out[kind][areaOf(kind, b.id)].push(b.text);
    if (keepRest) writes.push([p, rest]);
    else if (rest.trim()) throw new Error(`${file} has text outside its blocks: ${rest.trim().slice(0, 80)}`);
    else writes.push([p, null]);
  };
  run('2-shell.html', SCREEN_OPEN, SCREEN_CLOSE, 'screens', () => true, true);
  for (const f of ['3-scan-plan', '4-insights-settings', '4b-extra-screens', '4c-extra-screens', '4d-shopping-sharing-screens']) {
    run(`${f}.html`, SCREEN_OPEN, SCREEN_CLOSE, 'screens', () => true, false);
  }
  run('5-sheets.html', SHEET_OPEN, SHEET_CLOSE, 'sheets', (id) => areaOf('sheets', id) !== 'shell', true);
  for (const f of ['5b-extra-sheets', '5c-shopping-sharing-sheets']) run(`${f}.html`, SHEET_OPEN, SHEET_CLOSE, 'sheets', () => true, false);

  // Everything parsed and mapped: now write.
  fs.mkdirSync(path.join(parts, 'areas'), { recursive: true });
  for (const kind of ['screens', 'sheets']) {
    for (const [area, texts] of Object.entries(out[kind])) {
      fs.writeFileSync(path.join(parts, 'areas', `${area}-${kind}.html`), texts.length ? texts.join('\n') + '\n' : '');
    }
  }
  for (const [p, text] of writes) { if (text === null) fs.rmSync(p); else fs.writeFileSync(p, text); }
  console.log(`split: ${Object.values(out.screens).flat().length} screens, ${Object.values(out.sheets).flat().length} sheets and dialogs`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
