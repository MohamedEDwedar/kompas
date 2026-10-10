// The side-menu and menu-button rules of the frame contract, as one pure function over a Document, so the audit
// (inside Chromium, via .toString()) and a jsdom test run the same code. Keep it self-contained: no imports, no outer names.
export function menuProblems(document) {
  const p = [];
  const menu = document.querySelector('#sh-menu');
  if (!menu) return ['sh-menu is missing'];
  if (menu.querySelector('.badge')) p.push('sh-menu has a .badge');
  if (menu.querySelector('.drawer-foot')) p.push('sh-menu has a .drawer-foot');
  for (const t of menu.querySelectorAll('.drawer-group-title')) {
    if (t.getAttribute('role') !== 'heading' || !t.getAttribute('aria-level')) p.push(`sh-menu group "${t.textContent.trim()}" lacks role="heading" and aria-level`);
  }
  for (const r of menu.querySelectorAll('.drawer-row')) {
    const id = r.dataset.screen;
    const label = r.querySelector('.lbl')?.textContent.trim();
    if (!id) { p.push(`sh-menu row "${label}" has no data-screen`); continue; }
    const frame = document.querySelector('#s-' + id);
    if (!frame) p.push(`sh-menu row "${id}" has no frame #s-${id}`);
    if (!(r.getAttribute('onclick') || '').includes(`go('${id}')`)) p.push(`sh-menu row "${id}" does not go to its own screen`);
    const title = frame?.querySelector('.t-title')?.textContent.trim();
    if (frame && label !== title) p.push(`sh-menu row "${id}" says "${label}", its frame says "${title}"`);
  }
  for (const h of document.querySelectorAll('section.screen .header')) {
    const id = h.closest('section.screen').id.slice(2);
    const buttons = h.querySelectorAll('.icon-btn.menu');
    if (buttons.length > 1) p.push(`${id}: header has ${buttons.length} menu buttons`);
    if (buttons.length && h.firstElementChild !== buttons[0]) p.push(`${id}: the menu button is not the first element of the header`);
  }
  return p;
}
