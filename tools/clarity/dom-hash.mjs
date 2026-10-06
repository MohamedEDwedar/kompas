// node tools/clarity/dom-hash.mjs [prototype/kompas.html] > hashes.json
// A hash of every frame's static markup (no scripts run), so a refactor of where the markup lives can be proved harmless.
// Keys are sorted, so the output does not depend on the order the frames sit in.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { JSDOM } from 'jsdom';

const file = process.argv[2] ?? 'prototype/kompas.html';
const doc = new JSDOM(fs.readFileSync(file, 'utf8')).window.document;
const h = (el) => crypto.createHash('sha1').update(el.outerHTML).digest('hex').slice(0, 12);
const found = {};
for (const s of doc.querySelectorAll('section.screen')) found[s.id] = h(s);
for (const s of doc.querySelectorAll('#sheets > .sheet, #sheets > .dialog')) found[s.id] = h(s);
const out = {};
for (const k of Object.keys(found).sort()) out[k] = found[k];
console.log(JSON.stringify(out, null, 1));
