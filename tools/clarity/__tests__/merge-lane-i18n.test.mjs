import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeLanes } from '../merge-lane-i18n.mjs';

const source = [
  'Object.assign(NL, {',
  "'Today':'Vandaag',",
  "/* NL anchor (English first): add above. */",
  '});',
  'RULES.push(',
  "  [/^a$/, 'b'],",
  '  /* RULES anchor (English first) */',
  ');',
  'Object.assign(AR, {',
  "'Today':'اليوم',",
  "/* AR anchor (English first): add above. */",
  '});',
  'AR_RULES.push(',
  "  [/^a$/, 'ب'],",
  '  /* AR_RULES anchor (English first) */',
  ');',
].join('\n');

test('entries land above their own anchor, in lane order', () => {
  const { text } = mergeLanes(source, [
    { name: 'a', nl: { 'Money': 'Geld' }, ar: { 'Money': 'المال' }, rules: [] },
    { name: 'b', nl: { "Don't": 'Niet' }, ar: {}, rules: [] },
  ]);
  const lines = text.split('\n');
  assert.equal(lines[lines.findIndex((l) => l.includes('NL anchor')) - 2], "'Money':'Geld',");
  assert.ok(text.includes("'Don\\'t':'Niet',"));
  assert.ok(text.indexOf("'Money':'المال'") > text.indexOf('AR anchor') - 200);
  assert.ok(text.indexOf("'Money':'المال'") < text.indexOf('AR anchor'));
});

test('a rule pair goes above both rule anchors', () => {
  const { text } = mergeLanes(source, [{ name: 'a', nl: {}, ar: {}, rules: [{ nl: "[/^x$/, 'y']", ar: "[/^x$/, 'ي']" }] }]);
  assert.ok(text.indexOf("[/^x$/, 'y'],") < text.indexOf('RULES anchor'));
  assert.ok(text.indexOf("[/^x$/, 'ي'],") < text.indexOf('AR_RULES anchor'));
});

test('a key that already exists is reported as an override', () => {
  const { overrides } = mergeLanes(source, [{ name: 'a', nl: { Today: 'Nu' }, ar: {}, rules: [] }]);
  assert.deepEqual(overrides, ["nl 'Today'"]);
});

test('a key defined in 9-i18n.html (nl) or 8-ar.html (ar) is reported as an override too', () => {
  const extra = { nl: "const NL = {\n'Receipt':'Bon',\n};", ar: "const AR = {\n'Receipt':'الإيصال',\n};" };
  const { overrides } = mergeLanes(source, [{ name: 'a', nl: { Receipt: 'Kassabon', Money: 'Geld' }, ar: { Receipt: 'إيصال' }, rules: [] }], extra);
  assert.deepEqual(overrides, ["nl 'Receipt'", "ar 'Receipt'"]);
});

test('a key defined only in the other language is not an override', () => {
  const extra = { nl: "'Receipt':'Bon',", ar: '' };
  const { overrides } = mergeLanes(source, [{ name: 'a', nl: {}, ar: { Receipt: 'إيصال' }, rules: [] }], extra);
  assert.deepEqual(overrides, []);
});

test('bidi isolates are written as escapes', () => {
  const { text } = mergeLanes(source, [{ name: 'a', nl: { X: '⁨Y⁩' }, ar: {}, rules: [] }]);
  assert.ok(text.includes("'X':'\\u2068Y\\u2069',"));
});

test('newlines and </script are escaped so the value stays one literal inside the script', () => {
  const { text } = mergeLanes(source, [{ name: 'a', nl: { X: 'a\nb', Y: '</SCRIPT>' }, ar: {}, rules: [] }]);
  assert.ok(text.includes("'X':'a\\nb',"));
  assert.ok(text.includes("'Y':'<\\/SCRIPT>',"));
});

test('a key written with double quotes is reported as an override', () => {
  const dq = source.replace("'Today':'Vandaag'", '"Today":"Vandaag"');
  const { overrides } = mergeLanes(dq, [{ name: 'a', nl: { Today: 'X' }, ar: {}, rules: [] }]);
  assert.deepEqual(overrides, ["nl 'Today'"]);
});

test('a rule with only one language is refused', () => {
  assert.throws(() => mergeLanes(source, [{ name: 'a', nl: {}, ar: {}, rules: [{ nl: "[/^x$/, 'y']" }] }]), /both nl and ar/);
});

test('a missing anchor is refused', () => {
  assert.throws(() => mergeLanes('nothing', [{ name: 'a', nl: { A: 'B' }, ar: {}, rules: [] }]), /anchor not found/);
});

test('two lanes that define the same new key are reported, naming both lanes and both values', () => {
  const { overrides, text } = mergeLanes(source, [
    { name: 'money', nl: { Money: 'Geld' }, ar: { Money: 'المال' }, rules: [] },
    { name: 'plan', nl: { Money: 'Centen' }, ar: { Money: 'المال' }, rules: [] },
  ]);
  assert.deepEqual(overrides, [
    "nl 'Money': lane plan repeats lane money ('Centen' replaces 'Geld')",
    "ar 'Money': lane plan repeats lane money ('المال' replaces 'المال')",
  ]);
  assert.ok(text.includes("'Money':'Centen',")); // the later lane still wins, as before
});
