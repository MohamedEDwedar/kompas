#!/usr/bin/env node
// English first (spec docs/superpowers/specs/2026-09-27-english-first-design.md §2.1): a one-off conversion of the
// prototype from a Dutch source to an English source.
//
//   node tools/design-sync/english-first/convert.mjs --dry-run   → writes id-map.json and report.md only
//   node tools/design-sync/english-first/convert.mjs             → also rewrites prototype/parts/*.html
//
// What it does, using only the prototype's own dictionaries and rules (nothing is guessed):
// - every text node, aria-label / placeholder / title (and a text input's value) inside the stage, and every JS
//   string (plain, template, concatenation, and text inside HTML strings) whose Dutch has an EN entry gets that
//   English; a string with no entry that the rules translate today gets the English the rules show, but only when
//   the inverted rules give back exactly the same Dutch and Arabic (a verified round trip);
// - EN (Dutch → English) becomes NL (English → Dutch); AR, AR_CATS and AR_MONTHS are re-keyed by English;
//   CATS / MONTHS become NL_CATS / NL_MONTHS;
// - every rule pair (RULES[i] / AR_RULES[i]) is inverted to an English-anchored regex producing Dutch / Arabic; a
//   rule that cannot be inverted mechanically is reported, and only a hand-written rule (resolutions.mjs) replaces it.
//
// Collision rule (Review Focus 2): when two Dutch strings have the same English, the first one in dictionary order
// keeps the English as its key; the next ones get the key "<English>@2", "@3", … The prototype shows English
// without the marker; the id is the slug of the English plus "-2", "-3" (tools/design-sync/ids.mjs).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as acorn from 'acorn';
import { parse as parseHtml } from 'parse5';
import { slug, assignIds, stripMarker, markerOf } from '../ids.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

// build.py's order; 5b is spliced into 5-sheets before the sheet layer closes.
const BUILD_ORDER = ['1-head.html', '2-shell.html', '3-scan-plan.html', '4-insights-settings.html', '4b-extra-screens.html', '4c-extra-screens.html', '5-sheets.html', '6-ds.html', '7-js.html', '7b-extra-js.html', '8-ar.html', '9-i18n.html', '10-extra-i18n.html'];
const SHEET_MARKER = '      </div>\n    </div><!-- /phone -->';
const DICT_FILES = ['8-ar.html', '9-i18n.html', '10-extra-i18n.html'];
const TEXT_ATTRS = ['aria-label', 'placeholder', 'title'];
// Callees whose string arguments are ids, selectors, class names or modes, never copy.
const ID_CALLEES = new Set(['$', '$$', 'go', 'openSheet', 'openDialog', 'querySelector', 'querySelectorAll', 'getElementById', 'setAttribute', 'getAttribute', 'removeAttribute', 'hasAttribute', 'toggleAttribute', 'add', 'remove', 'toggle', 'contains', 'closest', 'matches', 'setAppTheme', 'setLang', 'insertAdjacentHTML', 'openCatPick', 'pickCat', 'pickCheckCat', 'setItem', 'getItem', 'addEventListener', 'createElement', 'split', 'join', 'replace', 'startsWith', 'endsWith', 'includes', 'indexOf']);
const FIRST_ARG_ONLY = new Set(['setAttribute', 'insertAdjacentHTML', 'setItem']);
const MONTHS_EN = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec';
const LRI = '⁦', PDI = '⁩';
const PH = i => String.fromCharCode(0xE000 + i); // placeholder for a template expression
const PH_RE = /[-]/g;

// ---------- small helpers ----------
const lineOf = (src, off) => src.slice(0, off).split('\n').length;
const hasLetter = s => /[A-Za-zÀ-ÿ]/.test(s);
const decodeEntities = s => s.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' })[e]);
// Encode as the original did: '&amp;' / '&nbsp;' only when the original text used them (a bare '&' stays bare).
const encAmp = (s, raw) => raw == null || raw.includes('&amp;') ? s.replace(/&/g, '&amp;') : s.replace(/&(?=[#\w])/g, '&amp;');
const encNbsp = (s, raw) => raw != null && raw.includes('&nbsp;') ? s.replace(/\u00a0/g, '&nbsp;') : s;
const encodeText = (s, raw) => encNbsp(encAmp(s, raw).replace(/</g, '&lt;'), raw);
const encodeAttr = (s, raw) => encNbsp(encAmp(s, raw).replace(/"/g, '&quot;'), raw);
const reEscape = s => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
export function jsStr(s, quote) {
  const q = quote || (s.includes("'") && !s.includes('"') ? '"' : "'");
  return q + s.replace(/\\/g, '\\\\').replace(new RegExp(q, 'g'), '\\' + q).replace(/\n/g, '\\n') + q;
}
const splitWs = s => { const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/); return [m[1], m[2], m[3]]; };

// ---------- assemble the parts as build.py does, keeping each part's offsets ----------
function assemble(partsDir) {
  const files = {};
  for (const f of fs.readdirSync(partsDir)) if (f.endsWith('.html')) files[f] = fs.readFileSync(path.join(partsDir, f), 'utf8');
  const segs = []; let html = '';
  const add = (file, from, to) => { segs.push({ file, docStart: html.length, fileStart: from }); html += files[file].slice(from, to); };
  for (const f of BUILD_ORDER) {
    if (!(f in files)) continue;
    if (f === '5-sheets.html' && files['5b-extra-sheets.html'] !== undefined) {
      const i = files[f].indexOf(SHEET_MARKER);
      if (i < 0) throw new Error('sheet-layer close marker not found');
      add(f, 0, i); add('5b-extra-sheets.html', 0, files['5b-extra-sheets.html'].length); add(f, i, files[f].length);
    } else add(f, 0, files[f].length);
  }
  const locate = off => { let s = segs[0]; for (const x of segs) { if (x.docStart <= off) s = x; else break; } return { file: s.file, off: off - s.docStart + s.fileStart }; };
  return { files, html, locate };
}

// ---------- the dictionaries and rules ----------
function scriptOf(src) {
  const s = src.indexOf('<script>'); const e = src.indexOf('</script>', s);
  if (s < 0 || e < 0) throw new Error('no <script> in a dictionary part');
  return { start: s + 8, code: src.slice(s + 8, e) };
}
const parseJs = code => acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true });

function loadDicts(files) {
  const parts = {}; // file -> { start, code, ast }
  for (const f of DICT_FILES) if (files[f] !== undefined) { const s = scriptOf(files[f]); parts[f] = { ...s, ast: parseJs(s.code) }; }
  const decl = []; // source of the data statements, evaluated to get the runtime values
  const objs = []; // { file, name: 'EN'|'AR'|..., node }
  const rules = []; // { file, set: 'RULES'|'AR_RULES', node (element ArrayExpression) }
  for (const f of DICT_FILES) {
    const p = parts[f]; if (!p) continue;
    for (const st of p.ast.body) {
      const src = p.code.slice(st.start, st.end);
      if (st.type === 'VariableDeclaration') {
        const d = st.declarations[0]; const name = d.id.name;
        if (['EN', 'AR', 'CATS', 'AR_CATS', 'MONTHS', 'AR_MONTHS'].includes(name)) { decl.push(src); objs.push({ file: f, name, node: d.init }); }
        if (['RULES', 'AR_RULES'].includes(name)) { decl.push(src); d.init.elements.forEach(el => rules.push({ file: f, set: name, node: el })); }
      } else if (st.type === 'ExpressionStatement' && st.expression.type === 'CallExpression') {
        const c = st.expression.callee;
        if (c.type === 'MemberExpression' && c.object.name === 'Object' && c.property.name === 'assign' && ['EN', 'AR'].includes(st.expression.arguments[0].name)) { decl.push(src); objs.push({ file: f, name: st.expression.arguments[0].name, node: st.expression.arguments[1] }); }
        if (c.type === 'MemberExpression' && ['RULES', 'AR_RULES'].includes(c.object.name) && c.property.name === 'push') { decl.push(src); st.expression.arguments.forEach(el => rules.push({ file: f, set: c.object.name, node: el })); }
      }
    }
  }
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(decl.join('\n') + '\nthis.EN = EN; this.AR = AR; this.RULES = RULES; this.AR_RULES = AR_RULES; this.CATS = typeof CATS === "undefined" ? {} : CATS; this.MONTHS = typeof MONTHS === "undefined" ? {} : MONTHS; this.AR_CATS = typeof AR_CATS === "undefined" ? {} : AR_CATS; this.AR_MONTHS = typeof AR_MONTHS === "undefined" ? {} : AR_MONTHS;', ctx);
  return { parts, objs, rules, EN: ctx.EN, AR: ctx.AR, RULES: ctx.RULES, AR_RULES: ctx.AR_RULES, CATS: ctx.CATS, MONTHS: ctx.MONTHS, AR_CATS: ctx.AR_CATS, AR_MONTHS: ctx.AR_MONTHS };
}

// The prototype's t() (9-i18n.html), for one language.
function makeT(dicts, rulesets) {
  return (s, lang) => {
    const [a, core, b] = splitWs(s); if (!core) return s;
    if (lang === 'src') return s;
    let r = dicts[lang]?.[core];
    if (r === undefined) { r = core; for (const [re, rep] of rulesets[lang] || []) r = r.replace(re, rep); }
    if (lang === 'ar') r = r.replace(/(?:[−+]\s?)?€\s?\d(?:[\d.,]*\d)?/g, x => LRI + x + PDI);
    return a + r + b;
  };
}

// ---------- rule inversion ----------
export function parseRuleRegex(re) {
  let s = re.source, start = '', end = '';
  const fail = reason => ({ ok: false, reason });
  if (s.startsWith('^')) { start = '^'; s = s.slice(1); } else if (s.startsWith('\\b')) { start = '\\b'; s = s.slice(2); }
  if (s.endsWith('$') && !s.endsWith('\\$')) { end = '$'; s = s.slice(0, -1); } else if (s.endsWith('\\b') && !s.endsWith('\\\\b')) { end = '\\b'; s = s.slice(0, -2); }
  const tokens = []; let lit = '', groups = 0, i = 0;
  const flush = () => { if (lit) { tokens.push({ lit }); lit = ''; } };
  while (i < s.length) {
    const c = s[i];
    if (c === '\\') { const n = s[i + 1]; if (/[.()[\]{}?*+|^$/\\-]/.test(n)) { lit += n; i += 2; continue; } return fail(`\\${n} outside a capture group`); }
    if (c === '(') {
      if (s[i + 1] === '?') return fail('a non-capturing group outside a capture group');
      let depth = 0, j = i, inClass = false;
      for (; j < s.length; j++) { const d = s[j]; if (d === '\\') { j++; continue; } if (inClass) { if (d === ']') inClass = false; continue; } if (d === '[') { inClass = true; continue; } if (d === '(') depth++; else if (d === ')' && --depth === 0) break; }
      const inner = s.slice(i + 1, j);
      if (/\((?!\?)/.test(inner.replace(/\\./g, '').replace(/\[[^\]]*\]/g, ''))) return fail('a nested capture group');
      flush(); tokens.push({ group: ++groups, src: inner }); i = j + 1; continue;
    }
    if (/[.[\]{}?*+|^$]/.test(c)) return fail(`regex syntax "${c}" outside a capture group`);
    lit += c; i++;
  }
  flush();
  return { ok: true, start, end, tokens, groups };
}
function parseTemplate(t) {
  const parts = []; let lit = '';
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '$') { const n = t[i + 1]; if (/\d/.test(n)) { if (lit) parts.push({ lit }); lit = ''; parts.push({ ref: +n }); i++; continue; } if (n === '$') { lit += '$'; i++; continue; } return null; }
    lit += t[i];
  }
  if (lit) parts.push({ lit });
  return parts;
}
// A captured Dutch date ("11 sep") reads "11 Sep" in the English the rules produce (the month rule runs later).
const enCapture = src => src.split('\\d{1,2} [a-z]{3}').join(`\\d{1,2} (?:${MONTHS_EN})`);
const sameTokens = (a, b) => JSON.stringify(a.tokens) === JSON.stringify(b.tokens);

// Returns { nl: code, ar: code } or { reason } for a rule that needs a hand-written replacement.
export function invertRule(enRule, arRule, arSrc) {
  const [re, rep] = enRule;
  if (typeof rep !== 'string') return { reason: 'the English replacement is a function' };
  const P = parseRuleRegex(re); if (!P.ok) return { reason: P.reason };
  const T = parseTemplate(rep); if (!T) return { reason: 'the English template uses "$" other than $n' };
  for (let g = 1; g <= P.groups; g++) { const n = T.filter(p => p.ref === g).length; if (n !== 1) return { reason: `group $${g} is used ${n} times in the English` }; }
  if (T.some(p => p.ref > P.groups)) return { reason: 'the English refers to a group the regex does not have' };
  for (let k = 1; k < T.length; k++) if (T[k].ref && T[k - 1].ref) return { reason: 'two captures touch in the English (no text between them)' };
  const order = T.filter(p => p.ref).map(p => p.ref); // English position k holds Dutch group order[k-1]
  const pos = g => order.indexOf(g) + 1;
  const mid = T.map(p => p.lit !== undefined ? reEscape(p.lit) : '(' + enCapture(P.tokens.find(t => t.group === p.ref).src) + ')').join('');
  const nlRe = `/${P.start}${mid}${P.end}/${re.flags}`;
  const nlRep = P.tokens.map(t => t.lit !== undefined ? t.lit.replace(/\$/g, '$$$$') : '$' + pos(t.group)).join('');
  const out = { nl: `[${nlRe}, ${jsStr(nlRep)}]`, order };
  if (!arRule) return { reason: 'no Arabic rule at the same index' };
  const [are, arep] = arRule;
  const A = parseRuleRegex(are); if (!A.ok) return { reason: 'Arabic regex: ' + A.reason };
  if (!sameTokens(A, P)) return { reason: 'the Arabic rule at the same index has a different regex' };
  const arRe = `/${A.start}${mid}${A.end}/${are.flags}`;
  if (typeof arep === 'string') {
    const AT = parseTemplate(arep); if (!AT) return { reason: 'the Arabic template uses "$" other than $n' };
    out.ar = `[${arRe}, ${jsStr(AT.map(p => p.lit !== undefined ? p.lit.replace(/\$/g, '$$$$') : '$' + pos(p.ref)).join(''))}]`;
  } else {
    if (order.some((g, k) => g !== k + 1)) return { reason: 'the Arabic replacement is a function and the English reorders the captures' };
    out.ar = `[${arRe}, ${arSrc}]`; // same captures in the same order; AR_CATS / AR_MONTHS are re-keyed by English
    out.arFunctionKept = true;
  }
  return out;
}

// ---------- HTML inside JS strings ----------
function splitHtml(v) {
  const out = []; const re = /<[^<>]*>/g; let last = 0, m;
  while ((m = re.exec(v))) { if (m.index > last) out.push({ tag: false, s: v.slice(last, m.index) }); out.push({ tag: true, s: m[0] }); last = re.lastIndex; }
  if (last < v.length) out.push({ tag: false, s: v.slice(last) });
  return out;
}
const looksHtml = s => /<\/?[a-zA-Z][^<>]*>/.test(s);
const cookRaw = raw => raw.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g, (_, e) => e[0] === 'u' ? String.fromCodePoint(parseInt(e.replace(/[u{}]/g, ''), 16)) : e[0] === 'x' ? String.fromCharCode(parseInt(e.slice(1), 16)) : ({ n: '\n', t: '\t', r: '\r', '0': '\0' })[e] ?? e);

// ---------- the conversion ----------
export function convert({ partsDir, dryRun = true, resolutions = {} } = {}) {
  const res = { keep: {}, keepFiles: {}, resolved: {}, rules: {}, jsSkip: [], patches: [], ...resolutions };
  const keepOf = (text, file) => res.keep[text] !== undefined ? 'keep: ' + res.keep[text] : res.keepFiles[file] !== undefined ? 'keep: ' + res.keepFiles[file] : null;
  const { files, html, locate } = assemble(partsDir);
  const D = loadDicts(files);
  const { EN, AR } = D;
  const tOld = makeT({ en: EN, ar: AR }, { en: D.RULES, ar: D.AR_RULES });

  // 1. The English key of every Dutch string (EN entries first, then Arabic-only ones), with the collision rule.
  const dutchKeys = [...new Set([...Object.keys(EN), ...Object.keys(AR)])];
  const englishOf = d => EN[d] !== undefined ? EN[d] : splitWs(tOld(d, 'en'))[1];
  const byEnglish = new Map();
  for (const d of dutchKeys) { const e = englishOf(d); if (!byEnglish.has(e)) byEnglish.set(e, []); byEnglish.get(e).push(d); }
  const D2E = {}; const collisions = [];
  for (const [e, ds] of byEnglish) {
    ds.forEach((d, i) => { D2E[d] = i ? `${e}@${i + 1}` : e; });
    if (ds.length > 1) collisions.push({ english: e, dutch: ds, keys: ds.map(d => D2E[d]) });
  }
  const arOnly = Object.keys(AR).filter(d => EN[d] === undefined);

  // 2. Rules.
  const NL_CATS = Object.fromEntries(Object.entries(D.CATS).map(([d, e]) => [e, d]));
  const NL_MONTHS = Object.fromEntries(Object.entries(D.MONTHS).map(([d, e]) => [e, d]));
  const AR_CATS2 = Object.fromEntries(Object.entries(D.AR_CATS).map(([d, a]) => [D.CATS[d] ?? d, a]));
  const AR_MONTHS2 = Object.fromEntries(Object.entries(D.AR_MONTHS).map(([d, a]) => [D.MONTHS[d] ?? d, a]));
  const enRuleNodes = D.rules.filter(r => r.set === 'RULES'), arRuleNodes = D.rules.filter(r => r.set === 'AR_RULES');
  const srcOf = (r, n) => D.parts[r.file].code.slice(n.start, n.end);
  const ambiguousRules = []; const ruleCode = { nl: [], ar: [] }; const arFunctionsKept = [];
  D.RULES.forEach((rule, i) => {
    const key = String(rule[0]);
    const arNode = arRuleNodes[i]?.node;
    const inv = invertRule(rule, D.AR_RULES[i], arNode?.elements?.[1] ? srcOf(arRuleNodes[i], arNode.elements[1]) : null);
    const hand = res.rules[key];
    if (inv.reason) {
      ambiguousRules.push({ index: i, rule: key, english: typeof rule[1] === 'string' ? rule[1] : '(function)', reason: inv.reason, file: enRuleNodes[i].file, line: lineOf(files[enRuleNodes[i].file], D.parts[enRuleNodes[i].file].start + enRuleNodes[i].node.start), resolution: hand ? 'hand-written' : null });
      ruleCode.nl.push(hand ? hand.nl : null); ruleCode.ar.push(hand ? hand.ar : null);
    } else {
      if (inv.arFunctionKept) arFunctionsKept.push(key);
      ruleCode.nl.push(hand ? hand.nl : inv.nl); ruleCode.ar.push(hand ? hand.ar : inv.ar);
    }
  });
  // The new rules, evaluated, so the round trips below test exactly what is written. An unresolved rule keeps its
  // Dutch-anchored regex (reported), which is a no-op on English text.
  const newRuleSrc = set => ruleCode[set].map((c, i) => c ?? srcOf(set === 'nl' ? enRuleNodes[i] : arRuleNodes[i], (set === 'nl' ? enRuleNodes[i] : arRuleNodes[i]).node));
  const rctx = { NL_CATS, NL_MONTHS, AR_CATS: AR_CATS2, AR_MONTHS: AR_MONTHS2 }; vm.createContext(rctx);
  vm.runInContext(`this.RULES = [${newRuleSrc('nl').join(',\n')}]; this.AR_RULES = [${newRuleSrc('ar').join(',\n')}];`, rctx);

  // 3. The new dictionaries (for the round trips) and the new translator.
  const NL = {}, AR2 = {};
  for (const d of Object.keys(EN)) NL[D2E[d]] = d;
  for (const d of arOnly) NL[D2E[d]] = d; // an Arabic-only string gets its Dutch too, so every string has all three
  for (const [d, a] of Object.entries(AR)) AR2[D2E[d]] = a;
  const tNew0 = makeT({ nl: NL, ar: AR2 }, { nl: rctx.RULES, ar: rctx.AR_RULES });
  const tNew = (s, lang) => lang === 'en' ? s.replace(/@\d+(?=\s*$)/, '') : tNew0(s, lang);

  // The round trip: the English shows what English showed, and gives back the same Dutch and Arabic.
  const roundTrip = (dutch, english) => {
    const why = [];
    if (tNew(english, 'en') !== tOld(dutch, 'en')) why.push(`en: ${JSON.stringify(tNew(english, 'en'))} ≠ ${JSON.stringify(tOld(dutch, 'en'))}`);
    if (tNew(english, 'nl') !== dutch) why.push(`nl: ${JSON.stringify(tNew(english, 'nl'))} ≠ ${JSON.stringify(dutch)}`);
    if (tNew(english, 'ar') !== tOld(dutch, 'ar')) why.push(`ar: ${JSON.stringify(tNew(english, 'ar'))} ≠ ${JSON.stringify(tOld(dutch, 'ar'))}`);
    return why;
  };

  const skippedIds = [], untranslated = [], refused = [], ruleConverted = [], composed = [], keptChanged = [], converted = [];
  const where = (file, off) => ({ file, line: lineOf(files[file], off) });
  // A whole string (no template placeholders). kind: 'html' | 'attr' | 'js' | 'js-html'.
  const convertText = (s, loc, kind) => {
    const [a, core, b] = splitWs(s);
    if (!core || !hasLetter(core) && tOld(core, 'en') === core) return null;
    if (D2E[core] !== undefined) {
      const e = D2E[core]; const why = roundTrip(core, e);
      if (why.length) { refused.push({ text: core, english: e, ...loc, kind, why }); return null; }
      converted.push({ text: core, english: e, ...loc, kind, via: 'dictionary' });
      return a + e + b;
    }
    const e = splitWs(tOld(core, 'en'))[1];
    // A plain JS string without a space is an id or a key ("vandaag-knop"): the rules' global fragments must not
    // turn it into English. It converts only through a dictionary entry of its own.
    if (e !== core && kind === 'js' && !/\s/.test(core)) { skippedIds.push({ text: core, english: e, ...loc }); return null; }
    if (e === core) {
      const why = roundTrip(core, core);
      if (why.length && (kind !== 'js' || /\s/.test(core))) keptChanged.push({ text: core, ...loc, kind, why, resolution: res.resolved[core] ?? null });
      if (kind !== 'js' && hasLetter(core)) untranslated.push({ text: core, ...loc, kind, resolution: keepOf(core, loc.file) });
      return null;
    }
    const why = roundTrip(core, e);
    if (why.length) { refused.push({ text: core, english: e, ...loc, kind, why }); return null; }
    ruleConverted.push({ text: core, english: e, ...loc, kind });
    converted.push({ text: core, english: e, ...loc, kind, via: 'rules' });
    return a + e + b;
  };
  // A string with placeholders (template expressions): convert through sample values, verified the same way.
  const SAMPLES = [
    j => String(73 + 11 * j), j => '€ ' + (47 + 11 * j), j => ['Zalando', 'Coolblue', 'Hema', 'Bever'][j], j => ['14:02', '09:41', '07:15', '22:30'][j],
  ];
  const CHECK = [j => String(64 + 13 * j), j => '€ ' + (29 + 13 * j) + ',50', j => ['Gamma', 'Praxis', 'Kruidvat', 'Etos'][j], j => ['08:05', '17:45', '11:11', '06:30'][j]];
  const PLURAL_CHECK = ['1', '2', '5', '11'];
  const fill = (v, types, gen) => v.replace(PH_RE, ch => { const j = ch.charCodeAt(0) - 0xE000; return gen[types[j]](j); });
  // Placeholders are numbered per template; a segment (text between tags, one attribute) is renumbered from 0.
  const convertComposed = (v, loc, kind) => {
    const used = [...new Set(v.match(PH_RE) || [])];
    if (!used.length) return convertText(v, loc, kind);
    const local = v.replace(PH_RE, ch => PH(used.indexOf(ch)));
    const r = convertComposedLocal(local, loc, kind);
    return r == null ? null : r.replace(PH_RE, ch => used[ch.charCodeAt(0) - 0xE000]);
  };
  const convertComposedLocal = (v, loc, kind) => {
    const [a, core, b] = splitWs(v);
    const slots = [...new Set(core.match(PH_RE) || [])].map(c => c.charCodeAt(0) - 0xE000);
    if (!slots.length) return convertText(v, loc, kind);
    if (!hasLetter(core.replace(PH_RE, ''))) return null;
    const n = Math.max(...slots) + 1;
    if (n > 4) { refused.push({ text: core.replace(PH_RE, '${…}'), english: '', ...loc, kind, why: ['more than 4 expressions in one sentence: convert by hand'] }); return null; }
    const combos = []; const rec = (acc) => { if (acc.length === n) { combos.push(acc); return; } for (let t = 0; t < SAMPLES.length; t++) rec([...acc, t]); }; rec([]);
    // Every sample typing that reads differently in English is a candidate; the one that translates the most words
    // wins (a number where an amount belongs may reach only a global fragment such as "mediaan", not the whole rule).
    const cands = [];
    for (const types of combos) {
      const s = fill(core, types, SAMPLES);
      const e = splitWs(tOld(s, 'en'))[1];
      if (e === s) continue;
      // find each slot's sample in the English, exactly once
      let eT = e; let ok = true;
      for (const j of slots) { const val = SAMPLES[types[j]](j); const k = eT.indexOf(val); if (k < 0 || eT.indexOf(val, k + 1) >= 0) { ok = false; break; } eT = eT.slice(0, k) + PH(j) + eT.slice(k + val.length); }
      if (!ok) continue;
      const checks = [[SAMPLES, s], [CHECK, fill(core, types, CHECK)]];
      if (types.every(t => t === 0)) for (const p of PLURAL_CHECK) checks.push([[() => p], core.replace(PH_RE, p)]);
      let why = [];
      for (const [gen, sd] of checks) {
        const se = gen.length === 1 ? eT.replace(PH_RE, gen[0]()) : fill(eT, types, gen);
        if (splitWs(tOld(sd, 'en'))[1] !== tNew(se, 'en')) { why.push(`en for ${JSON.stringify(sd)}: ${JSON.stringify(tNew(se, 'en'))} ≠ ${JSON.stringify(tOld(sd, 'en'))}`); break; }
        why = why.concat(roundTrip(sd, se).map(w => `${JSON.stringify(sd)} ${w}`));
        if (why.length) break;
      }
      const words = t => t.replace(PH_RE, ' ').split(/\s+/).filter(Boolean);
      const dw = words(core);
      cands.push({ eT, s, why, score: words(eT).filter(w => !dw.includes(w)).length });
    }
    if (cands.length) {
      const good = cands.filter(c => !c.why.length).sort((x, y) => y.score - x.score);
      if (!good.length) { const c = cands[0]; refused.push({ text: core.replace(PH_RE, '${…}'), english: c.eT.replace(PH_RE, '${…}'), ...loc, kind, why: c.why }); return null; }
      const best = good[0];
      const alts = [...new Set(good.filter(c => c.eT !== best.eT).map(c => c.eT.replace(PH_RE, '${…}')))];
      composed.push({ text: core.replace(PH_RE, '${…}'), english: best.eT.replace(PH_RE, '${…}'), ...loc, kind, sample: best.s + (alts.length ? ` (partial alternatives not taken: ${alts.join(' | ')})` : '') });
      return a + best.eT + b;
    }
    // no sample reads differently in English: a dictionary entry may hold the one concrete value the demo shows
    const re = new RegExp('^' + core.split(PH_RE).map(reEscape).join('(.+?)') + '$');
    const hits = Object.keys(EN).filter(d => re.test(d));
    if (hits.length) {
      const temps = new Set(); const why = [];
      for (const d of hits) {
        const m = d.match(re); let eT = EN[d]; let ok = true;
        slots.forEach((j, k) => { const val = m[k + 1]; const x = eT.indexOf(val); if (x < 0 || eT.indexOf(val, x + 1) >= 0) ok = false; else eT = eT.slice(0, x) + PH(j) + eT.slice(x + val.length); });
        if (!ok) { why.push(`${JSON.stringify(d)}: its value is not found in the English`); continue; }
        temps.add(eT);
      }
      if (temps.size === 1 && !why.length) {
        const eT = [...temps][0];
        composed.push({ text: core.replace(PH_RE, '${…}'), english: eT.replace(PH_RE, '${…}'), ...loc, kind, sample: hits.join(' | '), via: 'dictionary examples' });
        return a + eT + b;
      }
      refused.push({ text: core.replace(PH_RE, '${…}'), english: [...temps].join(' | ').replace(PH_RE, '${…}'), ...loc, kind, why: why.length ? why : ['the dictionary examples give different English templates'] });
      return null;
    }
    if (kind !== 'js') untranslated.push({ text: core.replace(PH_RE, '${…}'), ...loc, kind, resolution: keepOf(core.replace(PH_RE, '${…}'), loc.file) });
    return null;
  };
  // HTML inside a JS string (virtual string with placeholders): text between tags, and text attributes in tags.
  const convertHtmlString = (v, loc) => {
    let changed = false;
    const out = splitHtml(v).map(seg => {
      if (seg.tag) {
        return seg.s.replace(/(\s(?:aria-label|title|placeholder)=")([^"]*)(")/g, (m, p, val, q) => {
          const r = convertComposed(decodeEntities(val), loc, 'js-html');
          if (r == null) return m; changed = true; return p + encodeAttr(r, val) + q;
        });
      }
      const r = convertComposed(decodeEntities(seg.s), loc, 'js-html');
      if (r == null) return seg.s; changed = true; return encodeText(r, seg.s);
    }).join('');
    return changed ? out : null;
  };

  // 4. Walk the document.
  const edits = []; // { file, start, end, text }
  const edit = (docStart, docEnd, text) => { const a = locate(docStart), b = locate(docEnd); if (a.file !== b.file) throw new Error('an edit crosses two parts'); edits.push({ file: a.file, start: a.off, end: b.off, text }); };
  const doc = parseHtml(html, { sourceCodeLocationInfo: true });
  const jsEdits = (code, baseLoc) => { // returns [{start,end,text}] relative to code
    let ast; try { ast = parseJs(code); } catch (e) { return { error: String(e), out: [] }; }
    const out = []; const consumed = new Set();
    const loc = n => where(baseLoc.file, baseLoc.off(n.start));
    const skipStmt = st => res.jsSkip.some(name => new RegExp(`\\b${name}\\b`).test(code.slice(st.start, st.end).split('\n')[0]));
    const visit = (node, parent, key) => {
      if (!node || typeof node.type !== 'string') return;
      if (node.type === 'CallExpression') {
        const c = node.callee; const name = c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' && !c.computed ? c.property.name : null;
        if (name && ID_CALLEES.has(name)) node.arguments.forEach((a, k) => { if (a.type === 'Literal' && typeof a.value === 'string' && (!FIRST_ARG_ONLY.has(name) || k === 0)) consumed.add(a); });
      }
      if (node.type === 'BinaryExpression' && node.operator === '+' && !(parent && parent.type === 'BinaryExpression' && parent.operator === '+')) {
        const flat = []; const f = n => { if (n.type === 'BinaryExpression' && n.operator === '+') { f(n.left); f(n.right); } else flat.push(n); }; f(node);
        const lits = flat.filter(n => n.type === 'Literal' && typeof n.value === 'string');
        if (lits.length && lits.length < flat.length && flat[0].type === 'Literal' && typeof flat[0].value === 'string') {
          const exprs = []; const v = flat.map(n => n.type === 'Literal' && typeof n.value === 'string' ? n.value : (exprs.push(n), PH(exprs.length - 1))).join('');
          if (!looksHtml(v)) {
            const r = convertComposed(v, loc(node), 'js');
            if (r != null) {
              const esc = t => t.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
              out.push({ start: node.start, end: node.end, text: '`' + r.split(/([-])/).map(p => /^[-]$/.test(p) ? '${' + code.slice(exprs[p.charCodeAt(0) - 0xE000].start, exprs[p.charCodeAt(0) - 0xE000].end) + '}' : esc(p)).join('') + '`' });
              lits.forEach(l => consumed.add(l));
              return; // the expressions inside keep their source verbatim
            }
          }
        }
      }
      if (node.type === 'Literal' && typeof node.value === 'string' && !consumed.has(node)) {
        const raw = code.slice(node.start, node.end); const q = raw[0];
        let r = null;
        if (looksHtml(node.value)) { const h = convertHtmlString(node.value, loc(node)); if (h != null) r = h; }
        else r = convertText(node.value, loc(node), 'js');
        if (r != null && r !== node.value) out.push({ start: node.start, end: node.end, text: jsStr(r, q) });
      }
      if (node.type === 'TemplateLiteral' && !(parent && parent.type === 'TaggedTemplateExpression')) {
        const v = node.quasis.map((q, i) => cookRaw(q.value.raw) + (i < node.expressions.length ? PH(i) : '')).join('');
        const r = looksHtml(v) ? convertHtmlString(v, loc(node)) : convertComposed(v, loc(node), 'js');
        if (r != null && r !== v) {
          const esc = t => t.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
          // Rebuild: unchanged quasis keep their raw text; only the converted text is escaped anew.
          const pieces = r.split(/([-])/);
          const text = '`' + pieces.map(p => /^[-]$/.test(p) ? '${' + code.slice(node.expressions[p.charCodeAt(0) - 0xE000].start, node.expressions[p.charCodeAt(0) - 0xE000].end) + '}' : esc(p)).join('') + '`';
          // Nested templates inside the expressions are visited separately; their edits fall inside this range, so
          // this edit is emitted per quasi instead of for the whole literal.
          const origPieces = v.split(/([-])/);
          if (pieces.length === origPieces.length && pieces.every((p, k) => (k % 2 === 1) === /^[-]$/.test(p) && (k % 2 === 0 || p === origPieces[k]))) {
            node.quasis.forEach((q, k) => { const np = pieces[2 * k]; if (np !== cookRaw(q.value.raw)) out.push({ start: q.start, end: q.end, text: esc(np) }); });
          } else if (!node.expressions.some(e => /`/.test(code.slice(e.start, e.end)))) out.push({ start: node.start, end: node.end, text });
          else refused.push({ text: v.replace(PH_RE, '${…}'), english: r.replace(PH_RE, '${…}'), ...loc(node), kind: 'js', why: ['the English reorders a template whose expressions hold nested templates: convert by hand'] });
        }
      }
      for (const k of Object.keys(node)) {
        if (k === 'parent') continue;
        const c = node[k];
        if (Array.isArray(c)) c.forEach(x => visit(x, node, k)); else if (c && typeof c.type === 'string') visit(c, node, k);
      }
    };
    for (const st of ast.body) if (!skipStmt(st)) visit(st, null, null);
    return { out };
  };

  const walk = (node, inStage, noTranslate) => {
    if (node.nodeName === '#text') {
      if (!inStage || noTranslate) return;
      const l = node.sourceCodeLocation; if (!l) return;
      const raw = html.slice(l.startOffset, l.endOffset);
      const pos = locate(l.startOffset);
      const r = convertText(node.value, where(pos.file, pos.off), 'html');
      if (r != null) {
        const [a, , b] = splitWs(raw); const [, core] = splitWs(r);
        edit(l.startOffset, l.endOffset, a + encodeText(core, raw) + b);
      }
      return;
    }
    if (!node.tagName && !node.childNodes) return;
    let stage = inStage, noT = noTranslate;
    if (node.attrs) {
      const attr = n => node.attrs.find(a => a.name === n);
      if ((attr('class')?.value || '').split(/\s+/).includes('stage')) stage = true;
      if (attr('translate')?.value === 'no') noT = true;
      const l = node.sourceCodeLocation;
      if (node.tagName === 'script') {
        const txt = node.childNodes?.[0]; const tl = txt?.sourceCodeLocation;
        if (txt && tl) {
          const pos = locate(tl.startOffset);
          if (!DICT_FILES.includes(pos.file)) {
            const { out } = jsEdits(txt.value, { file: pos.file, off: o => pos.off + o });
            for (const e of out) edit(tl.startOffset + e.start, tl.startOffset + e.end, e.text);
          }
        }
        return;
      }
      if (node.tagName === 'style') return;
      if (stage && !noT && l?.attrs) {
        for (const a of node.attrs) {
          const al = l.attrs[a.name]; if (!al) continue;
          const rawAttr = html.slice(al.startOffset, al.endOffset);
          const eq = rawAttr.indexOf('='); if (eq < 0) continue;
          const qc = rawAttr[eq + 1]; const quoted = qc === '"' || qc === "'";
          const vStart = al.startOffset + eq + 1 + (quoted ? 1 : 0), vEnd = al.endOffset - (quoted ? 1 : 0);
          const pos = locate(al.startOffset);
          const isTextInput = node.tagName === 'input' && (!attr('type') || attr('type').value === 'text') && !attr('inputmode');
          if (TEXT_ATTRS.includes(a.name) || (a.name === 'value' && isTextInput)) {
            const r = convertText(a.value, where(pos.file, pos.off), 'attr');
            if (r != null) { const rawV = html.slice(vStart, vEnd); edit(vStart, vEnd, qc === "'" ? encAmp(r, rawV).replace(/'/g, '&#39;') : encodeAttr(r, rawV)); }
          } else if (/^on[a-z]+$/.test(a.name)) {
            const { out } = jsEdits(a.value, { file: pos.file, off: () => pos.off });
            if (out.length) {
              let v = a.value; for (const e of [...out].sort((x, y) => y.start - x.start)) v = v.slice(0, e.start) + e.text + v.slice(e.end);
              edit(vStart, vEnd, encodeAttr(v, html.slice(vStart, vEnd)));
            }
          }
        }
      }
    }
    for (const c of node.childNodes || []) walk(c, stage, noT);
    if (node.content) walk(node.content, stage, noT); // <template>
  };
  walk(doc, false, false);

  // 5. The dictionary parts: EN → NL, AR re-keyed, CATS / MONTHS, rules.
  const dictEdits = []; // { file, start, end, text } in file offsets
  const dEdit = (f, s, e, text) => dictEdits.push({ file: f, start: D.parts[f].start + s, end: D.parts[f].start + e, text });
  const seenEn = new Map(); const dead = [];
  for (const o of D.objs.filter(o => o.name === 'EN')) for (const p of o.node.properties) { if (seenEn.has(p.key.value)) dead.push({ ...seenEn.get(p.key.value), set: 'EN' }); seenEn.set(p.key.value, { file: o.file, p, value: p.value.value }); }
  const seenAr = new Map();
  for (const o of D.objs.filter(o => o.name === 'AR')) for (const p of o.node.properties) { if (seenAr.has(p.key.value)) dead.push({ ...seenAr.get(p.key.value), set: 'AR' }); seenAr.set(p.key.value, { file: o.file, p, value: p.value.value }); }
  const deadSet = new Set(dead.map(d => d.p));
  const dropProp = (f, code, p) => { let e = p.end; while (code[e] === ',' || code[e] === ' ') e++; dEdit(f, p.start, e, ''); };
  for (const o of D.objs) {
    const code = D.parts[o.file].code;
    if (o.name === 'EN' || o.name === 'AR') {
      for (const p of o.node.properties) {
        if (deadSet.has(p)) { dropProp(o.file, code, p); continue; }
        if (o.name === 'EN') dEdit(o.file, p.start, p.end, `${jsStr(D2E[p.key.value])}:${jsStr(p.key.value)}`);
        else dEdit(o.file, p.key.start, p.key.end, jsStr(D2E[p.key.value]));
      }
    }
    if (['CATS', 'MONTHS', 'AR_CATS', 'AR_MONTHS'].includes(o.name)) {
      const map = o.name.endsWith('CATS') ? D.CATS : D.MONTHS;
      for (const p of o.node.properties) {
        const k = p.key.type === 'Literal' ? p.key.value : p.key.name;
        if (o.name.startsWith('AR_')) dEdit(o.file, p.key.start, p.key.end, p.key.type === 'Literal' ? jsStr(map[k] ?? k) : (map[k] ?? k));
        else dEdit(o.file, p.start, p.end, p.key.type === 'Literal' ? `${jsStr(p.value.value)}:${jsStr(k)}` : `${p.value.value}:${jsStr(k)}`);
      }
    }
  }
  // Arabic-only strings: their Dutch goes into NL, at the end of the last NL object (the same id order as before).
  const lastEn = D.objs.filter(o => o.name === 'EN').at(-1);
  if (arOnly.length && lastEn) {
    const code = D.parts[lastEn.file].code; const close = lastEn.node.end - 1;
    let ins = close; while (/\s/.test(code[ins - 1])) ins--;
    const needComma = code[ins - 1] !== ',' && code[ins - 1] !== '{';
    dEdit(lastEn.file, ins, ins, (needComma ? ',' : '') + '\n/* English first: strings that had only an Arabic entry; their Dutch, so every string has all three languages. */\n' + arOnly.map(d => `${jsStr(D2E[d])}:${jsStr(d)}`).join(',') + ',');
  }
  // Declarations and references renamed.
  for (const f of Object.keys(D.parts)) {
    const { code, ast } = D.parts[f];
    for (const st of ast.body) {
      if (st.type === 'VariableDeclaration') {
        const d = st.declarations[0]; const rn = { EN: 'NL', CATS: 'NL_CATS', MONTHS: 'NL_MONTHS' }[d.id.name];
        if (rn) dEdit(f, d.id.start, d.id.end, rn);
      } else if (st.type === 'ExpressionStatement' && st.expression.type === 'CallExpression' && st.expression.arguments[0]?.name === 'EN' && st.expression.callee.object?.name === 'Object') {
        const a = st.expression.arguments[0]; dEdit(f, a.start, a.end, 'NL');
      }
    }
    void code;
  }
  // Rules, element by element (comments and layout stay).
  D.rules.forEach(r => {
    const i = (r.set === 'RULES' ? enRuleNodes : arRuleNodes).indexOf(r);
    const c = ruleCode[r.set === 'RULES' ? 'nl' : 'ar'][i];
    if (c != null) dEdit(r.file, r.node.start, r.node.end, c);
  });

  // 6. Apply.
  const all = [...edits, ...dictEdits];
  const rewrittenFiles = {};
  for (const f of Object.keys(files)) {
    const es = all.filter(e => e.file === f).sort((a, b) => b.start - a.start || b.end - a.end);
    for (let k = 1; k < es.length; k++) if (es[k].end > es[k - 1].start) throw new Error(`overlapping edits in ${f} at ${es[k].start}`);
    let s = files[f]; for (const e of es) s = s.slice(0, e.start) + e.text + s.slice(e.end);
    rewrittenFiles[f] = s;
  }
  const patchesApplied = [];
  for (const p of res.patches) {
    const s = rewrittenFiles[p.file];
    const n = s === undefined ? 0 : s.split(p.find).length - 1;
    patchesApplied.push({ ...p, count: n });
    if (n === 1) rewrittenFiles[p.file] = s.replace(p.find, () => p.replace);
  }

  // 7. Ids: old (slug of the Dutch) → new (slug of the English key).
  const oldIds = assignIds(dutchKeys, slug);
  const newKeys = [...new Set([...Object.keys(EN).filter(d => !deadSet.has(d)).map(d => D2E[d]), ...arOnly.map(d => D2E[d]), ...Object.keys(AR).map(d => D2E[d])])];
  const newIds = assignIds(newKeys, k => slug(stripMarker(k)) + (markerOf(k) ? '-' + markerOf(k) : ''));
  const idMap = {}; for (const d of dutchKeys) idMap[oldIds.get(d)] = newIds.get(D2E[d]);

  const result = { rewrittenFiles, idMap, untranslated, collisions, ambiguousRules, refused, keptChanged, ruleConverted, composed, dead: dead.map(d => ({ set: d.set, dutch: d.p.key.value, value: d.value, file: d.file })), arOnly, arFunctionsKept, patchesApplied, converted, skippedIds };
  result.report = report(result, dryRun);
  if (!dryRun) for (const [f, s] of Object.entries(rewrittenFiles)) if (s !== files[f]) fs.writeFileSync(path.join(partsDir, f), s);
  return result;
}

// ---------- report.md ----------
const cell = s => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
function report(r, dryRun) {
  const L = [];
  const unresolvedU = r.untranslated.filter(u => !u.resolution);
  const unresolvedR = r.ambiguousRules.filter(a => !a.resolution);
  L.push('# English first — conversion report', '');
  L.push(`Generated by \`tools/design-sync/english-first/convert.mjs\`${dryRun ? ' --dry-run' : ''} on \`prototype/parts/\`. Spec: \`docs/superpowers/specs/2026-09-27-english-first-design.md\` §2.1.`, '');
  L.push('## Summary', '');
  L.push('| Item | Count | Open |', '|---|---|---|');
  L.push(`| Strings converted through the dictionary | ${r.converted.filter(c => c.via === 'dictionary').length} | — |`);
  L.push(`| Strings converted through the rules (English the rules show today; round trip verified) | ${r.ruleConverted.length} | — |`);
  L.push(`| Composed JS strings converted (templates, concatenations) | ${r.composed.length} | — |`);
  L.push(`| 1. Untranslated Dutch strings (Review Focus 1) | ${r.untranslated.length} | ${unresolvedU.length} |`);
  L.push(`| 2. Collisions: one English for several Dutch strings (Review Focus 2) | ${r.collisions.length} | — |`);
  L.push(`| 3. Rules that cannot be inverted mechanically | ${r.ambiguousRules.length} | ${unresolvedR.length} |`);
  L.push(`| 4. Conversions refused (the round trip would change a language) | ${r.refused.length} | ${r.refused.length} |`);
  L.push(`| 5. Strings left as they are whose Dutch or Arabic the new rules would change | ${r.keptChanged.length} | ${r.keptChanged.filter(k => !k.resolution).length} |`);
  L.push(`| 6. Dead duplicate dictionary entries dropped | ${r.dead.length} | — |`);
  L.push(`| 7. Hand patches (resolutions.mjs) | ${r.patchesApplied.length} | ${r.patchesApplied.filter(p => p.count !== 1).length} |`);
  L.push(`| Id changes (old Dutch id → new English id, see id-map.json) | ${Object.entries(r.idMap).filter(([a, b]) => a !== b).length} of ${Object.keys(r.idMap).length} | — |`, '');
  L.push('## 1. Untranslated Dutch strings (Review Focus 1)', '', 'Strings in the stage with no EN entry that the rules leave as they are, so English shows them as written today. Nothing is guessed: each stays as it is unless a human decides otherwise (`keep` in resolutions.mjs records the decision).', '');
  const byText = new Map(); for (const u of r.untranslated) { if (!byText.has(u.text)) byText.set(u.text, []); byText.get(u.text).push(u); }
  L.push('| Text | Where | Resolution |', '|---|---|---|');
  for (const [t, us] of byText) L.push(`| ${cell(t)} | ${cell([...new Set(us.map(u => `${u.file}:${u.line}`))].slice(0, 4).join(', ') + (us.length > 4 ? ` (+${us.length - 4})` : ''))} | ${cell(us[0].resolution || 'OPEN')} |`);
  L.push('', '## 2. Collisions (Review Focus 2)', '', 'Collision rule: the first Dutch string (dictionary order) keeps the English as its key; the next get `<English>@2`, `@3`. The prototype shows the English without the marker; ids get `-2`, `-3`. Both Dutch texts (and both Arabic texts) are kept.', '');
  L.push('| English | Dutch strings | Keys |', '|---|---|---|');
  for (const c of r.collisions) L.push(`| ${cell(c.english)} | ${cell(c.dutch.join(' / '))} | ${cell(c.keys.map(k => '`' + k + '`').join(' / '))} |`);
  L.push('', '## 3. Rules that cannot be inverted mechanically', '', 'Each needs a hand-written English-anchored rule (resolutions.mjs `rules`).', '');
  L.push('| # | Rule (Dutch-anchored) | English | Reason | Resolution |', '|---|---|---|---|---|');
  for (const a of r.ambiguousRules) L.push(`| ${a.index} | \`${cell(a.rule)}\` | ${cell(a.english)} | ${cell(a.reason)} | ${cell(a.resolution || 'OPEN')} |`);
  if (r.arFunctionsKept.length) { L.push('', `Arabic rules whose replacement is a function kept as written (same captures, same order; AR_CATS / AR_MONTHS are now keyed by English): ${r.arFunctionsKept.length}.`); }
  L.push('', '## 4. Conversions refused', '', 'The English exists, but the inverted rules would not give back exactly the same Dutch or Arabic. Left as they are; each needs a human decision.', '');
  L.push('| Text | English | Where | Why |', '|---|---|---|---|');
  for (const x of r.refused) L.push(`| ${cell(x.text)} | ${cell(x.english)} | ${x.file}:${x.line} | ${cell(x.why.join('; '))} |`);
  L.push('', '## 5. Strings left as they are whose Dutch or Arabic would change', '');
  L.push('| Text | Where | Why | Resolution |', '|---|---|---|---|');
  for (const x of r.keptChanged) L.push(`| ${cell(x.text)} | ${x.file}:${x.line} | ${cell(x.why.join('; '))} | ${cell(x.resolution || 'OPEN')} |`);
  L.push('', '## 6. Dead duplicate dictionary entries', '', 'The same Dutch key twice in one dictionary: the later entry wins at runtime, so the earlier one never showed. Dropped.', '');
  L.push('| Dictionary | Dutch | Dropped value | File |', '|---|---|---|---|');
  for (const d of r.dead) L.push(`| ${d.set} | ${cell(d.dutch)} | ${cell(d.value)} | ${d.file} |`);
  L.push('', '## 7. Hand patches', '');
  L.push('| File | Why | Applied |', '|---|---|---|');
  for (const p of r.patchesApplied) L.push(`| ${p.file} | ${cell(p.why)} | ${p.count === 1 ? 'yes' : `NO (found ${p.count}×)`} |`);
  L.push('', '## Appendix A. Strings converted through the rules', '', 'No EN entry; the English is what the rules show today, and the inverted rules give back the same Dutch and Arabic.', '');
  L.push('| Dutch | English | Where |', '|---|---|---|');
  const seen = new Set();
  for (const x of r.ruleConverted) { const k = x.text + '|' + x.english; if (seen.has(k)) continue; seen.add(k); L.push(`| ${cell(x.text)} | ${cell(x.english)} | ${x.file}:${x.line} |`); }
  L.push('', '## Appendix B. Composed JS strings converted', '');
  L.push('| Dutch | English | Where | Checked with |', '|---|---|---|---|');
  for (const x of r.composed) L.push(`| ${cell(x.text)} | ${cell(x.english)} | ${x.file}:${x.line} | ${cell(x.sample)} |`);
  L.push('', '## Appendix C. Arabic-only strings given their Dutch in NL', '', r.arOnly.map(d => '`' + d + '`').join(', ') || '—', '');
  return L.join('\n');
}

// ---------- CLI ----------
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const dryRun = process.argv.includes('--dry-run');
  const root = path.resolve(here, '../../..');
  const resFile = path.join(here, 'resolutions.mjs');
  const resolutions = fs.existsSync(resFile) ? (await import(pathToFileURL(resFile).href)).default : {};
  const r = convert({ partsDir: path.join(root, 'prototype/parts'), dryRun, resolutions });
  fs.writeFileSync(path.join(here, 'id-map.json'), JSON.stringify(r.idMap, null, 2) + '\n');
  fs.writeFileSync(path.join(here, 'report.md'), r.report + '\n');
  const open = r.untranslated.filter(u => !u.resolution).length + r.ambiguousRules.filter(a => !a.resolution).length + r.refused.length + r.keptChanged.filter(k => !k.resolution).length + r.patchesApplied.filter(p => p.count !== 1).length;
  console.log(`${dryRun ? 'dry run' : 'converted'}: ${Object.values(r.rewrittenFiles).length} parts; ${r.converted.length} strings, ${r.composed.length} composed; untranslated ${r.untranslated.length}, collisions ${r.collisions.length}, ambiguous rules ${r.ambiguousRules.length}, refused ${r.refused.length}, kept-but-changed ${r.keptChanged.length}; ${open} open`);
}
