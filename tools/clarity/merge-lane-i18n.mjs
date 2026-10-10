// node tools/clarity/merge-lane-i18n.mjs
// Merges prototype/lanes/*.json into the dictionaries of prototype/parts/10-extra-i18n.html at their anchors, and writes
// tools/clarity/renames.json (old English -> new English, read by C3). Prints every key that overrides an existing one.
// An existing key is one defined in 10-extra-i18n.html (its NL part for nl, its AR part for ar), in 9-i18n.html (nl) or in 8-ar.html (ar).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const esc = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/<\/(script)/gi, '<\\/$1').replace(/[\u2066-\u2069]/g, (c) => '\\u' + c.charCodeAt(0).toString(16));
const entry = (k, v) => `'${esc(k)}':'${esc(v)}',\n`;

/**
 * @param source text of 10-extra-i18n.html
 * @param lanes  [{ name, nl, ar, rules }]
 * @param extra  { nl?: string, ar?: string } more text in which an existing key counts as defined (9-i18n.html, 8-ar.html)
 */
export function mergeLanes(source, lanes, extra = {}) {
  const lineStart = (re) => {
    const i = source.search(re);
    if (i < 0) throw new Error(`anchor not found: ${re}`);
    return source.lastIndexOf('\n', i) + 1;
  };
  const at = {
    nl: lineStart(/\/\* NL anchor/), rules: lineStart(/\/\* RULES anchor/),
    ar: lineStart(/\/\* AR anchor/), arRules: lineStart(/\/\* AR_RULES anchor/),
  };
  // The file holds the NL entries, then the RULES, then the AR entries, then the AR_RULES.
  const known = { nl: source.slice(0, at.rules) + '\n' + (extra.nl ?? ''), ar: source.slice(at.rules) + '\n' + (extra.ar ?? '') };
  const add = { nl: '', rules: '', ar: '', arRules: '' };
  const overrides = [];
  const added = { nl: new Map(), ar: new Map() }; // key -> { lane, value }: what an earlier lane of this run already defined
  for (const lane of lanes) {
    for (const lang of ['nl', 'ar']) {
      for (const [k, v] of Object.entries(lane[lang] ?? {})) {
        const before = added[lang].get(k);
        if (before) overrides.push(`${lang} '${k}': lane ${lane.name} repeats lane ${before.lane} ('${v}' replaces '${before.value}')`);
        else if ([`'${esc(k)}':`, `"${esc(k)}":`].some((n) => known[lang].includes(n))) overrides.push(`${lang} '${k}'`);
        added[lang].set(k, { lane: lane.name, value: v });
        add[lang] += entry(k, v);
      }
    }
    for (const r of lane.rules ?? []) {
      if (!r.nl || !r.ar) throw new Error(`lane ${lane.name}: a rule needs both nl and ar`);
      add.rules += `  ${r.nl},\n`;
      add.arRules += `  ${r.ar},\n`;
    }
  }
  let text = source;
  for (const key of Object.keys(at).sort((a, b) => at[b] - at[a])) text = text.slice(0, at[key]) + add[key] + text.slice(at[key]);
  return { text, overrides };
}

function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(here, '../..');
  const dir = path.join(root, 'prototype/lanes');
  const parts = path.join(root, 'prototype/parts');
  const file = path.join(parts, '10-extra-i18n.html');
  const lanes = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => ({ name: f.replace(/\.json$/, ''), ...JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) }));
  const extra = { nl: fs.readFileSync(path.join(parts, '9-i18n.html'), 'utf8'), ar: fs.readFileSync(path.join(parts, '8-ar.html'), 'utf8') };
  const { text, overrides } = mergeLanes(fs.readFileSync(file, 'utf8'), lanes, extra);
  fs.writeFileSync(file, text);
  const renames = Object.assign({}, ...lanes.map((l) => l.renames ?? {}));
  fs.writeFileSync(path.join(here, 'renames.json'), JSON.stringify(Object.fromEntries(Object.entries(renames).sort()), null, 2) + '\n');
  console.log(`merged ${lanes.length} lanes: ${lanes.map((l) => `${l.name} (${Object.keys(l.nl ?? {}).length} nl, ${Object.keys(l.ar ?? {}).length} ar, ${(l.rules ?? []).length} rules)`).join(', ')}`);
  console.log(overrides.length ? `OVERRIDES (read each; a shared English key changes every frame that uses it):\n  ${overrides.join('\n  ')}` : 'no overrides');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
