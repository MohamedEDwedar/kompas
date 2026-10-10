import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { menuProblems } from '../menu-rules.mjs';

const page = (menu, header = '<button class="icon-btn menu"></button><button class="icon-btn profile"></button>') => new JSDOM(`<body>
<section class="screen" id="s-plan"><div class="header area">${header}</div></section>
<section class="screen" id="s-plan-income"><div class="scroll"><div class="t-title">Income</div></div></section>
<div id="sh-menu">${menu}</div></body>`).window.document;
const good = '<div class="drawer-group-title" role="heading" aria-level="2">Plan</div><button class="drawer-row" data-screen="plan-income" onclick="go(&apos;plan-income&apos;)"><span class="lbl">Income</span></button>';

test('a correct menu and header pass', () => assert.deepEqual(menuProblems(page(good)), []));

test('every broken rule is reported', () => {
  const bad = '<span class="badge"></span><div class="drawer-foot"></div><div class="drawer-group-title">Plan</div><button class="drawer-row"><span class="lbl">X</span></button><button class="drawer-row" data-screen="plan-income" onclick="go(&apos;plan&apos;)"><span class="lbl">Salary</span></button>';
  const out = menuProblems(page(bad, '<button class="icon-btn profile"></button><button class="icon-btn menu"></button><button class="icon-btn menu"></button>')).join('\n');
  for (const re of [/\.badge/, /\.drawer-foot/, /lacks role/, /no data-screen/, /says "Salary"/, /does not go to its own screen/, /2 menu buttons/, /not the first element/]) assert.match(out, re);
});

test('a row whose screen has no frame is reported', () => {
  const row = `<button class="drawer-row" data-screen="gone" onclick="go('gone')"><span class="lbl">Gone</span></button>`;
  assert.match(menuProblems(page(good + row)).join('\n'), /"gone" has no frame/);
});

test('a row whose onclick goes elsewhere is reported', () => {
  const row = `<button class="drawer-row" data-screen="plan-income" onclick="go('plan')"><span class="lbl">Income</span></button>`;
  assert.match(menuProblems(page(row)).join('\n'), /does not go to its own screen/);
});
