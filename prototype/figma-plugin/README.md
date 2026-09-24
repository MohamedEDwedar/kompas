# Kompas Push — Figma plugin

Builds the Kompas design system and every prototype screen inside a Figma file, using the prototype itself as the source (the plugin UI *is* `kompas.html` plus an exporter).

## Why a plugin
The Figma MCP server on a Starter plan allows 20 tool calls a month, which is far too few for 61 screens. A development plugin runs the same Plugin API code with no call limit.

## Install (once)
1. Open the **Figma desktop app** (development plugins do not run in the browser).
2. Open the target file: https://www.figma.com/design/TL771MO76d1ChdfWqCPMop (file "Kompas", created 13 Sep 2026).
3. Menu → **Plugins → Development → Import plugin from manifest…** and pick `prototype/figma-plugin/manifest.json`.

## Run
1. Plugins → Development → **Kompas Push**. The prototype opens inside the plugin window with a "Push to Figma" panel at the bottom right.
2. Tick what you want (defaults: tokens + styles, components, all screens in English light) and press **Push**.
3. Watch the log. Pages appear: **Components**, **Screens · EN · light**, **Sheets · EN · light**, **Dialogs · EN · light**, plus Arabic and dark pages if ticked.

What gets created
- Variables: collections **Color** and **Category** (Light/Dark modes; on a Starter plan, which allows one mode per collection, dark values land in **Color Dark** / **Category Dark**), **Spacing**, **Radius**, **Size**. Every variable carries WEB code syntax `var(--…)` and scopes.
- Text styles `hero, amount-xl, amount-l, figure, kicker, title, section, body, amount, meta, small` — display styles (hero, amount-xl, amount-l, figure, title) in **Fraunces**, the rest in **Manrope** — plus `ar/…` in Noto Naskh Arabic (display) / Noto Sans Arabic. Effect styles `shadow/card`, `shadow/button`, `shadow/fab`, `shadow/hero`.
- Components: captures grouped into variant sets (new since 24 Sep 2026: FigureTile, PeriodBar, CompassRing, CategoryTile, DayBars) (PaceRuler by Status, Chip by Kind, Button by Kind, Banner by Kind, AlertRow by Severity, TransactionRow by State, HeroNumber by State) and single components for the rest.
- Screens: one 412 × 915 frame per screen, editable layers (rectangles with variable-bound fills, text in the real fonts, icons as vectors).

## Rebuild the plugin UI after editing the prototype
```
python prototype/build.py
```
This regenerates `kompas.html` and `figma-plugin/ui.html`.

## Known limits
- Layers are absolutely positioned (no auto-layout); the hero's soft glow is dropped.
- Screens are captured at the visible height (915 px); content below the fold is not included.
- Fonts must exist in Figma: Fraunces, Manrope, Noto Naskh Arabic and Noto Sans Arabic are Google Fonts and load automatically (Fraunces exposes optical-size instances; the plugin picks the largest one for the wanted weight). Older files that still hold IBM Plex keep working; Inter is the last fallback.
