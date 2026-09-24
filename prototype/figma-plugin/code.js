// Kompas Push — Figma plugin main thread. Receives tokens, components and screens from ui.html (the prototype + exporter)
// and builds variables, styles, components and screen frames with the Plugin API.
figma.showUI(__html__, { width: 1280, height: 960, themeColors: true });

const FALLBACK = 'Inter';
let fontIndex = null;           // family -> Set(styles)
const varByHex = { light: {}, dark: {} }; // "#RRGGBB" -> Variable (fill binding)
let collections = {};
const grid = {};                 // page name -> { x, y, rowH, col }
const compGroups = {};           // name -> [{ node, props }]

const log = (text) => figma.ui.postMessage({ type: 'log', text });
const ack = () => figma.ui.postMessage({ type: 'ack' });

async function ensureFonts() {
  if (fontIndex) return;
  fontIndex = {};
  for (const f of await figma.listAvailableFontsAsync()) {
    (fontIndex[f.fontName.family] = fontIndex[f.fontName.family] || new Set()).add(f.fontName.style);
  }
}
function pickFamily(css) {
  const first = (css || '').split(',')[0].replace(/["']/g, '').trim();
  if (fontIndex[first]) return first;
  // Identity refresh (24 Sep 2026): Fraunces (display) + Manrope (UI), Noto Naskh / Noto Sans Arabic. Older files may still hold IBM Plex.
  const chain = /Naskh/i.test(first) ? ['Noto Naskh Arabic', 'Noto Sans Arabic', 'IBM Plex Sans Arabic']
    : /Arabic/i.test(first) ? ['Noto Sans Arabic', 'IBM Plex Sans Arabic']
    : /Fraunces|Georgia|serif/i.test(css || '') && !/sans-serif/i.test((css || '').split(',')[0]) ? ['Fraunces', 'Georgia', 'Manrope']
    : ['Manrope', 'IBM Plex Sans'];
  for (const f of chain) if (fontIndex[f]) return f;
  return FALLBACK;
}
function pickStyle(family, style) {
  const styles = fontIndex[family] || new Set([style]);
  if (styles.has(style)) return style;
  const norm = s => s.replace(/\s+/g, '').toLowerCase();
  for (const s of styles) if (norm(s) === norm(style)) return s;
  if (style === 'SemiBold') { for (const s of styles) if (norm(s) === 'semibold' || norm(s) === 'demibold') return s; }
  // Fraunces ships optical-size instances ("9pt SemiBold" … "144pt SemiBold"); take the largest optical size that ends with the wanted weight.
  const ends = [...styles].filter(s => norm(s).endsWith(norm(style)) && !/italic/i.test(s)).sort((a, b) => (parseInt(b) || 0) - (parseInt(a) || 0));
  if (ends.length) return ends[0];
  return styles.has('Regular') ? 'Regular' : [...styles][0];
}
async function font(cssFamily, style) {
  await ensureFonts();
  const family = pickFamily(cssFamily); const st = pickStyle(family, style);
  const fn = { family, style: st };
  await figma.loadFontAsync(fn);
  return fn;
}
const rgb = c => ({ r: c.r, g: c.g, b: c.b });
const hex = c => '#' + [c.r, c.g, c.b].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
function parseCss(v) {
  v = (v || '').trim();
  let m = v.match(/^#([0-9a-f]{6})$/i); if (m) { const n = parseInt(m[1], 16); return { r: (n >> 16 & 255) / 255, g: (n >> 8 & 255) / 255, b: (n & 255) / 255, a: 1 }; }
  m = v.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/); if (m) return { r: +m[1] / 255, g: +m[2] / 255, b: +m[3] / 255, a: m[4] === undefined ? 1 : +m[4] };
  return null;
}
function solid(c, theme) {
  let p = { type: 'SOLID', color: rgb(c), opacity: c.a };
  const v = theme && c.a === 1 && varByHex[theme] && varByHex[theme][hex(c)];
  if (v) p = figma.variables.setBoundVariableForPaint(p, 'color', v);
  return p;
}
function gradient(g) {
  // CSS angle → Figma gradient transform (unit square). 135deg = top-left → bottom-right.
  const a = ((g.angle || 180) - 90) * Math.PI / 180; const cx = 0.5, cy = 0.5;
  const dx = Math.cos(a) / 2, dy = Math.sin(a) / 2;
  const x0 = cx - dx, y0 = cy - dy, x1 = cx + dx, y1 = cy + dy;
  // transform maps [0,1] gradient space onto the vector (x0,y0)->(x1,y1)
  const vx = x1 - x0, vy = y1 - y0;
  return { type: 'GRADIENT_LINEAR', gradientTransform: [[vx, -vy, x0], [vy, vx, y0]], gradientStops: g.stops.map((s, i) => ({ position: i / (g.stops.length - 1), color: { ...rgb(s), a: s.a } })) };
}
function effects(list) {
  return (list || []).map(s => ({ type: 'DROP_SHADOW', color: { ...rgb(s.color), a: s.color.a }, offset: { x: s.x, y: s.y }, radius: s.blur, spread: s.spread || 0, visible: true, blendMode: 'NORMAL' }));
}
function place(page, node, gap = 60, perRow = 6) {
  const g = grid[page.id] = grid[page.id] || { x: 0, y: 0, rowH: 0, col: 0 };
  node.x = g.x; node.y = g.y; g.x += node.width + gap; g.rowH = Math.max(g.rowH, node.height); g.col++;
  if (g.col >= perRow) { g.col = 0; g.x = 0; g.y += g.rowH + gap * 2; g.rowH = 0; }
}
async function getPage(name) {
  let p = figma.root.children.find(c => c.name === name);
  if (!p) { p = figma.createPage(); p.name = name; }
  await figma.setCurrentPageAsync(p);
  return p;
}

async function buildFrame(payload, theme) {
  const f = figma.createFrame(); f.name = payload.name; f.resize(payload.w, payload.h); f.clipsContent = true;
  f.fills = payload.bg ? [solid(payload.bg, theme)] : [];
  const errors = [];
  for (const n of payload.nodes) {
    try {
      if (n.t === 'rect') {
        const r = figma.createRectangle(); r.name = n.name; r.x = n.x; r.y = n.y; r.resize(Math.max(1, n.w), Math.max(1, n.h));
        r.fills = n.fill ? [n.fill.type === 'gradient' ? gradient(n.fill) : solid(n.fill.color, theme)] : [];
        const rad = n.radius || [0, 0, 0, 0]; const cap = v => Math.min(v, Math.min(n.w, n.h) / 2);
        r.topLeftRadius = cap(rad[0]); r.topRightRadius = cap(rad[1]); r.bottomRightRadius = cap(rad[2]); r.bottomLeftRadius = cap(rad[3]);
        if (n.stroke) { r.strokes = [solid(n.stroke.color, theme)]; r.strokeWeight = n.stroke.w; r.strokeAlign = 'INSIDE'; }
        if (n.shadows && n.shadows.length) r.effects = effects(n.shadows);
        r.opacity = n.op == null ? 1 : n.op;
        f.appendChild(r);
        if (n.strokeLeft) { const s = figma.createRectangle(); s.name = 'accent'; s.x = n.x; s.y = n.y; s.resize(n.strokeLeft.w, n.h); s.fills = [solid(n.strokeLeft.color, theme)]; s.topLeftRadius = s.bottomLeftRadius = cap(rad[0]); f.appendChild(s); }
      } else if (n.t === 'text') {
        const fn = await font(n.family, n.style);
        const t = figma.createText(); t.fontName = fn; t.characters = n.text; t.fontSize = n.size;
        t.lineHeight = { value: n.lh, unit: 'PIXELS' };
        if (n.ls && n.ls !== 'normal') t.letterSpacing = { value: parseFloat(n.ls), unit: 'PIXELS' };
        t.fills = n.color ? [solid(n.color, theme)] : [];
        const rtl = n.dir === 'rtl';
        t.textAlignHorizontal = n.align === 'center' ? 'CENTER' : (n.align === 'right' || n.align === 'end') ? (rtl ? 'LEFT' : 'RIGHT') : (n.align === 'left' || n.align === 'start') ? (rtl ? 'RIGHT' : 'LEFT') : (rtl ? 'RIGHT' : 'LEFT');
        t.name = n.text.slice(0, 40);
        f.appendChild(t);
        if (n.valign === 'center') { t.textAutoResize = 'NONE'; t.resize(Math.max(2, n.w), n.h); t.textAlignVertical = 'CENTER'; t.x = n.x; t.y = n.y; }
        else if (n.wrap) { t.textAutoResize = 'HEIGHT'; t.resize(Math.max(2, n.w + 2), n.h); t.x = n.x; t.y = n.y - Math.max(0, (n.lh - n.h) / 2); }
        else { t.textAutoResize = 'WIDTH_AND_HEIGHT'; t.x = n.align === 'center' ? n.x + (n.w - t.width) / 2 : (n.align === 'right' || n.align === 'end') && !rtl ? n.x + n.w - t.width : rtl && (n.align === 'start' || n.align === 'left' || n.align === 'right' || n.align === 'end') ? n.x + n.w - t.width : n.x; t.y = n.y - Math.max(0, (n.lh - n.h) / 2); }
      } else if (n.t === 'svg') {
        const s = figma.createNodeFromSvg(n.svg); s.name = n.name; s.x = n.x; s.y = n.y; s.resize(Math.max(1, n.w), Math.max(1, n.h)); if (n.op != null) s.opacity = n.op; f.appendChild(s);
      }
    } catch (e) { errors.push((n.name || n.t) + ': ' + e.message); }
  }
  if (errors.length) log(`${payload.name}: ${errors.length} node errors (${errors.slice(0, 3).join('; ')})`);
  return f;
}

async function buildTokens(tk) {
  await ensureFonts();
  const existing = await figma.variables.getLocalVariableCollectionsAsync();
  // Starter plans allow one mode per collection: try Light/Dark modes, fall back to a second "… Dark" collection.
  let singleMode = false;
  const mk = (name, modes) => { let c = existing.find(x => x.name === name); if (!c) { c = figma.variables.createVariableCollection(name); c.renameMode(c.modes[0].modeId, modes[0]); for (const m of modes.slice(1)) { try { c.addMode(m); } catch (e) { singleMode = true; } } } return c; };
  const color = mk('Color', ['Light', 'Dark']); const cat = mk('Category', ['Light', 'Dark']); const spacing = mk('Spacing', ['Value']); const radius = mk('Radius', ['Value']); const size = mk('Size', ['Value']);
  const colorDark = singleMode ? mk('Color Dark', ['Dark']) : null; const catDark = singleMode ? mk('Category Dark', ['Dark']) : null;
  if (singleMode) log('Starter plan: one mode per collection, dark values go to "Color Dark" / "Category Dark".');
  collections = { color, cat, spacing, radius, size };
  const locals = await figma.variables.getLocalVariablesAsync();
  const getVar = (name, coll, type) => locals.find(v => v.name === name && v.variableCollectionId === coll.id) || figma.variables.createVariable(name, coll, type);
  const modeId = (coll, name) => (coll.modes.find(m => m.name === name) || coll.modes[0]).modeId;
  let count = 0;
  const colorScopes = key => /paper|sheet|soft|-bg$/.test(key) ? ['FRAME_FILL', 'SHAPE_FILL'] : /^ink/.test(key) ? ['TEXT_FILL', 'SHAPE_FILL', 'STROKE_COLOR'] : ['ALL_FILLS', 'STROKE_COLOR'];
  for (const [group, coll, dark, prefix] of [[tk.color, color, colorDark, 'color-'], [tk.cat, cat, catDark, 'cat-']]) {
    for (const key of Object.keys(group)) {
      const short = key.slice(prefix.length); if (short === 'action' || short === 'scrim') continue;
      const name = prefix.slice(0, -1) + '/' + short;
      for (const theme of ['light', 'dark']) {
        const c = parseCss(group[key][theme]); if (!c) continue;
        const target = theme === 'dark' && dark ? dark : coll; const v = getVar(name, target, 'COLOR');
        v.setValueForMode(modeId(target, theme === 'light' ? 'Light' : 'Dark'), { r: c.r, g: c.g, b: c.b, a: c.a });
        v.scopes = colorScopes(short); v.setVariableCodeSyntax('WEB', `var(--${key})`);
        if (c.a === 1) varByHex[theme][hex(c)] = varByHex[theme][hex(c)] || v;
      }
      count++;
    }
  }
  for (const [group, coll, scope] of [[tk.space, spacing, ['GAP']], [tk.radius, radius, ['CORNER_RADIUS']], [tk.size, size, ['WIDTH_HEIGHT']]]) {
    for (const key of Object.keys(group)) { const v = getVar(key.replace(/^(space|radius|size)-/, '$1/'), coll, 'FLOAT'); v.setValueForMode(coll.modes[0].modeId, group[key]); v.scopes = scope; v.setVariableCodeSyntax('WEB', `var(--${key})`); count++; }
  }
  // text styles
  const styles = figma.getLocalTextStyles();
  for (const [name, t] of Object.entries(tk.text)) {
    const fn = await font(t.family || 'Manrope', t.style);
    let s = styles.find(x => x.name === name) || figma.createTextStyle(); s.name = name; s.fontName = fn; s.fontSize = t.size; s.lineHeight = { value: t.lh, unit: 'PIXELS' }; if (t.ls && t.ls !== 'normal') s.letterSpacing = { value: parseFloat(t.ls), unit: 'PIXELS' };
    s.description = `Kompas text style ${name}`;
  }
  if (fontIndex['Noto Sans Arabic'] || fontIndex['IBM Plex Sans Arabic']) for (const [name, t] of Object.entries(tk.text)) { const fn = await font(t.familyAr || 'Noto Sans Arabic', t.style); let s = styles.find(x => x.name === 'ar/' + name) || figma.createTextStyle(); s.name = 'ar/' + name; s.fontName = fn; s.fontSize = t.size + (t.size <= 16 ? 1 : 0); s.lineHeight = { value: Math.round(t.lh * 1.1), unit: 'PIXELS' }; }
  const effs = figma.getLocalEffectStyles();
  for (const [name, list] of Object.entries(tk.effect)) { let s = effs.find(x => x.name === name) || figma.createEffectStyle(); s.name = name; s.effects = effects(list); }
  log(`tokens: ${count} variables, ${Object.keys(tk.text).length} text styles, ${Object.keys(tk.effect).length} effect styles`);
}

async function buildComponents(list) {
  const page = await getPage('Components');
  for (const c of list) {
    const frame = await buildFrame(c, 'light');
    page.appendChild(frame);
    const comp = figma.createComponentFromNode(frame);
    const props = c.props || {}; const keys = Object.keys(props);
    comp.name = keys.length ? keys.map(k => `${k}=${props[k]}`).join(', ') : c.name;
    (compGroups[c.name] = compGroups[c.name] || []).push({ node: comp, props });
  }
  let sets = 0;
  for (const [name, items] of Object.entries(compGroups)) {
    const variants = items.filter(i => Object.keys(i.props).length);
    if (variants.length > 1) {
      const set = figma.combineAsVariants(variants.map(i => i.node), page); set.name = name; set.layoutMode = 'HORIZONTAL'; set.itemSpacing = 24; set.paddingLeft = set.paddingRight = set.paddingTop = set.paddingBottom = 24; set.primaryAxisSizingMode = 'AUTO'; set.counterAxisSizingMode = 'AUTO';
      set.description = `Kompas ${name} · variants from the prototype`; place(page, set, 60, 3); sets++;
    } else for (const i of items) { i.node.name = name; i.node.description = `Kompas ${name}`; place(page, i.node, 60, 4); }
  }
  log(`components: ${list.length} captured, ${sets} variant sets`);
}

async function buildScreen(p) {
  const pageName = p.group ? `${p.group} · ${p.lang.toUpperCase()} · ${p.theme}` : `Screens · ${p.lang.toUpperCase()} · ${p.theme}`;
  const page = await getPage(pageName);
  const f = await buildFrame(p, p.theme);
  f.cornerRadius = 0; page.appendChild(f); place(page, f, 80, 6);
}

figma.ui.onmessage = async (msg) => {
  try {
    if (msg.type === 'tokens') await buildTokens(msg.payload);
    else if (msg.type === 'components') await buildComponents(msg.payload);
    else if (msg.type === 'screen') await buildScreen(msg.payload);
    else if (msg.type === 'done') { log('All done. Pages: Components, Screens, Sheets, Dialogs.'); }
  } catch (e) { log('error: ' + e.message); }
  ack();
};
