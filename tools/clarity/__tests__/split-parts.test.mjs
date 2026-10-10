import test from 'node:test';
import assert from 'node:assert/strict';
import { extractBlocks, SCREEN_OPEN, SCREEN_CLOSE, SHEET_OPEN, SHEET_CLOSE } from '../split-parts.mjs';

const screens = [
  '      <!-- ===== A ===== -->',
  '      <section class="screen" id="s-a" data-tab="today">',
  '        <div>a</div>',
  '      </section>',
  '',
  '      <!-- multi',
  '           line -->',
  '      <section class="screen no-tabs" id="s-b">',
  '      </section>',
].join('\n');

test('screens: each block keeps its leading comment, multi-line comments included', () => {
  const { blocks, rest } = extractBlocks(screens, SCREEN_OPEN, SCREEN_CLOSE);
  assert.deepEqual(blocks.map((b) => b.id), ['a', 'b']);
  assert.match(blocks[0].text, /^ {6}<!-- ===== A ===== -->\n {6}<section/);
  assert.match(blocks[1].text, /<!-- multi\n {11}line -->\n {6}<section/);
  assert.equal(rest.trim(), '');
});

const sheets = [
  '        <div class="sheet" id="sh-one" hidden data-component="Sheet/One">',
  '          <div class="handle"></div>',
  '        </div>',
  '',
  '        <div class="dialog" id="dlg-two" hidden data-component="Dialog"><div class="t-section">x</div></div>',
  '        <div class="sheet drawer" id="sh-three" hidden>',
  '        </div>',
].join('\n');

test('sheets: a multi-line sheet and a one-line dialog are both blocks', () => {
  const { blocks } = extractBlocks(sheets, SHEET_OPEN, SHEET_CLOSE);
  assert.deepEqual(blocks.map((b) => b.id), ['sh-one', 'dlg-two', 'sh-three']);
});

test('take(): a block that is not taken stays in rest, in place', () => {
  const { blocks, rest } = extractBlocks(sheets, SHEET_OPEN, SHEET_CLOSE, (id) => id !== 'sh-one');
  assert.deepEqual(blocks.map((b) => b.id), ['dlg-two', 'sh-three']);
  assert.match(rest, /id="sh-one"/);
});

test('lines outside any block stay in rest', () => {
  const text = ['<svg>', '</svg>', screens].join('\n');
  const { rest } = extractBlocks(text, SCREEN_OPEN, SCREEN_CLOSE);
  assert.equal(rest.trim(), '<svg>\n</svg>');
});

test('an unclosed block is an error', () => {
  assert.throws(() => extractBlocks('      <section class="screen" id="s-x">\n', SCREEN_OPEN, SCREEN_CLOSE), /never closed/);
});
