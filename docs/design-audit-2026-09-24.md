# Design audit and light-mode redesign — Today, Transactions, Insights, Chat (24 Sep 2026)

Scope: the three screen families the owner asked to be re-engineered — the dashboard (`today` and its states), the transaction breakdown (`transactions`, `insights`, `insights-category`) and the AI chat (`chat`, `chat-empty`). Light mode first; Dutch, Arabic (RTL) and dark mode were checked on every changed screen.

Constraints kept on purpose: IBM Plex Sans, the existing colour tokens, colour with three jobs only (brand, category, status), sentence case, no second accent hue, calm voice, the demo dataset of UI spec §11.2. Everything below is a prototype change (`prototype/parts/*`) with the generated `design/`, `theme/` and `i18n/` files regenerated; the reference screenshots and the React Native screens are the next step (see "What follows").

Before/after board: `docs/design-audit/before-after-key-screens.png`. Per screen: `docs/design-audit/before-<id>.png` and `after-<id>.png`.

## 1. Audit — what held the current screens back

### Today (dashboard)
| # | Finding | Severity | Fix |
|---|---|---|---|
| T1 | The hero number (44 px) is the "one memorable element" but sits at the same visual weight as the surrounding cards; the cycle bar's 12 px labels at 75 % white fall below 4.5:1 on the gradient. | High | Hero 52/56 with cents 28, two-layer glow, thicker cycle bar, foot labels 12/16 at 82 % white and weight 500. |
| T2 | "How is this calculated?" was a hidden tap on the whole card; nothing announced it. | High | A glass pill on the hero head row carries the label; the whole card still opens the sheet. |
| T3 | Quick actions used three separate shadowed cards with purple (Clothing) and green (Income) icon tiles — category colours on actions breaks the three-jobs rule. | High | One card, three segments separated by hairlines, all icons in brand blue. |
| T4 | Key figures were a four-row settings list with mixed 14/16 px in one line; Balance, Fixed costs, Rent and Outstanding read as equals. | High | `FigureTile` grid: a wide Balance tile (22 px figure, "2 accounts ›" link), then Fixed costs and Outstanding side by side with their meta and status chip. |
| T5 | Budgets (the signature pace rulers) were the only content not on a card, so they read as filler between cards. | Medium | Rulers on a card with hairlines; track 10 px, round category dot, tick extended. Section header gains "11 days left". |
| T6 | "To confirm" was two count chips without an affordance. | Medium | Two list rows with tiles and chevrons, consistent with Plan and Settings rows. |
| T7 | Three shadowed header icon buttons competed with the brand bar. | Low | Icon buttons become hairline-bordered (`IconButton`), radius 13. |

### Transactions (breakdown)
| # | Finding | Severity | Fix |
|---|---|---|---|
| X1 | A breakdown screen with no breakdown: the list started immediately, the period total lived on another tab. | High | `PeriodBar` card: "Variable this period € 642,70", a proportional `StackBar` of the seven categories and the three biggest as a legend. |
| X2 | Rows stacked up to four chips (category, e-mail, pending, Klarna) plus a third line; the bol.com row was a wall of chips. | High | One category chip and at most one status chip per row; provenance ("via e-mail") and the instalment plan move to a quiet third line. |
| X3 | Day groups sat on the paper background with hairlines only, unlike every other list in the app. | Medium | Each day group is a card under its day header. |
| X4 | Amounts at weight 500 did not lead the row. | Medium | `amount` text style becomes 600 (tabular figures unchanged). |
| X5 | Filter chips were square-cornered rectangles, the same shape as category tags. | Low | Filter chips are 36 px pills; tags keep radius 8. The search field is a 24 px pill without a border. |
| X6 | The needs-review "?" chip looked like a category tag. | Low | Dashed hairline "review" chip variant. |

### Insights (breakdown)
| # | Finding | Severity | Fix |
|---|---|---|---|
| I1 | "+ € 120" was rendered as a red `over` chip — a status colour carrying a comparison, against §1.3 and §5.18 ("plain ink, no colour"). | High | Plain `ink-2` text under the 36 px figure. |
| I2 | The headline card had no visual of the split. | High | The same `StackBar` as Transactions under the headline. |
| I3 | Planned-vs-actual used a 110 px label column; "Coffee & snacks" wrapped, bars were 8 px and 4 px, over-limit rows looked like the others. | High | Full-width `BarPair`: label and amounts on one line, a 10 px planned track with the actual fill under it, "+ € 6" over chip. |
| I4 | Cycle selector: two 40 px shadowed square buttons flanking a 14 px date. | Medium | One 44 px pill with two 32 px round buttons inside. |
| I5 | The groceries donut and its legend floated on the paper. | Medium | On a card, donut 128 px, legend 7 px rhythm, the per-item average as a footer. |
| I6 | Category chart: the Nibud reference line used the amber `tight` status colour and label; the median line had no label. | High | Median: solid brand line with a brand-soft label; Nibud: dashed `ink-3` line with a neutral label. Past cycles at brand 24 %, the current cycle in the category colour. Chart on a card with its caption. |
| I7 | Shops list had no sense of share. | Low | Avatars plus a share bar and percentage per shop. |

### Chat (AI insights)
| # | Finding | Severity | Fix |
|---|---|---|---|
| C1 | The answer was one sentence in a white bubble; the figure the user asked for was buried in prose, and the tool-call chip read as a label. | High | Structured answer: a figure card (28 px "€ 71" + one-line meta), the prose, a provenance line with a search icon ("looked up: receipts this period") and one action link ("View groceries ›"). |
| C2 | Suggested prompts were three large white cards in the middle of an empty thread, at the same weight as the answer. | High | Prompts become brand-soft pills in a horizontal row above the composer; the thread stays calm. |
| C3 | The composer was a plain field with a small icon. | Medium | 48 px pill input and a 44 px gradient send button with an accessible label. |
| C4 | The assistant had no identity; user and assistant bubbles differed only in colour. | Medium | The Kompas mark leads every answer; the user bubble keeps the gradient with a 6 px tail. |
| C5 | Empty state was a sentence and four link-cards. | Medium | Intro block with the mark and the sentence, then the four prompts as rows with chat tiles. |
| C6 | The spec says the assistant is "plain on paper"; the prototype used a white card. | Low | Prose is plain on paper; only the figure block is a card. |

## 1b. Second pass (v2) — structural changes after owner feedback ("not noticeable enough")

The first pass kept the card grammar and polished it. The owner asked for a visibly different, more visual and clearer app. v2 changes the structure of the four screens:

| Screen | v2 change | Why |
|---|---|---|
| Today | **Sky header**: the brand bar, title and hero share one full-bleed gradient surface with a curved bottom edge; cards float up over it. The hero is set flat on the sky (58 px figure) next to a 96 px **CompassRing** showing the cycle (fill = days elapsed, "11 days" in the centre). | The one number the app exists for now owns the top third of the screen; the ring turns "day 21 of 31" into a shape. |
| Today | **DayBars**: a per-day spending chart of the cycle (today solid, remaining days as stubs) with the period total and the per-day average. | Answers "how has this period gone" at a glance; the same component heads Transactions. |
| Today | **CategoryTile** grid replaces the pace-ruler list: each budget is a tile with a 56 px ring (fill = spent ÷ limit in the category colour, status colour when tight/over) that carries the **pace tick** at the elapsed fraction — the pace ruler's tick, now on a dial. | Four budgets visible at once, each readable in a glance; the signature tick survives. Pace rulers remain on Plan → Budgets. |
| Transactions | PeriodBar now holds the DayBars chart above the category stack. | The breakdown screen opens with a breakdown. |
| Insights | Headline becomes a **Breakdown** card: a 172 px donut of all seven categories with the period total in the centre and a ranked legend (dot, name, share bar, amount, %). A **Trend** card (12 cycles, median line) follows. | Proportion first, trend second, then planned-vs-actual. |
| Chat | Answers embed their data: the "where did my money go" answer carries the category stack and legend; the snacks answer carries **MiniBars** per shop. Each answer ends with follow-up pills. | A data conversation, not a text one. |

States: payday (ring at day 1, banner on the sky), negative (red sky, red rings where over) and first run (no-payday) keep the same structure. The sky height follows the hero (`skyFit`), so banners above the hero stay inside it.

New strings (NL → EN/AR): "Uitgaven deze periode", "€ 31 per dag gemiddeld", "dagen", "per winkel", "Per bon", "Vergelijk met vorige periode", "Verdeling", "Trend", "opgezocht: periodeoverzicht".

## 1c. Third pass (v3) — shorter header, denser data

Owner feedback on v2: the header idea works but is too tall; data visualisation and separation still need more.

- **Sky height −35 %** (≈ 330 → ≈ 200 px before the first card): the "Vandaag" title is dropped on sky screens (the tab bar and brand bar already say where you are), the sync line sits directly under the brand bar, the hero figure is 52 px, the "Hoe is dit berekend?" pill moves beside the label, and "dag 21 van 31" becomes the caption under the ring. The curved sky edge gets a soft shadow so the content layer reads as a separate plane.
- **DayBars gains the allowance line**: a dashed brand line at € 37 per day with a label; days above the allowance are drawn in `tight`. The same chart heads Transactions.
- **Balance tile** carries a 7-day balance sparkline; **Fixed costs** shows a paid-so-far track ("€ 680 van € 1.830 betaald") above the next commitment and its status chip; **Openstaand** shows the two Klarna purchases as a two-segment track with their names and amounts.
- **Separation**: `space/section` 28 → 32 (matches §4 SectionHeader), so zones (figures · this period · budgets · to confirm · latest) breathe.

New string: "€ 37 per dag" (EN "€ 37 per day", AR "€ 37 في اليوم"). Token changed: `space/section` 32.

## 1d. Fourth pass (v4) — a new identity (palette part reverted, see 1e)

Owner feedback on v3: "still polishing; I need a full redesign and a new identity." v4 changes the visual language of the whole app through the tokens (all 62 screens, both themes, three languages):

| Layer | Before | After |
|---|---|---|
| Paper | cool grey `#F2F4FA` | warm cream `#F6F3EC`; dark `#120F1E` |
| Brand | bank blue `#2557D6` | plum `#4B2E83` / deep `#2B1A52`; dark `#B79CF0` |
| Sky / hero | blue gradient, blue glow | plum gradient `#2A1A4E → #5B3AA6` with an **amber glow** `#F2A65A` (also the mark's north tick) |
| Type | IBM Plex Sans everywhere | **Fraunces** for figures, titles, wordmark, verdict; **Manrope** for UI; Noto Naskh / Noto Sans Arabic |
| Shape | radius 12 / 8 / 16 / 24 | 14 / 14 (pill chips) / 20 / 28; avatar 14 |
| Shadows | ink-blue tinted | tinted with the new ink `#1B1730` and plum |
| Categories | clothing purple, savings violet | clothing magenta `#B83280`, savings bronze `#9A7B1E`, the rest re-tuned for cream |

What did not change: the three colour jobs, the status colours' meaning, the voice, the demo dataset, the v3 structure (sky, CompassRing, CategoryTile, DayBars, Breakdown, chat charts).

Pipeline: `extract.mjs` now emits a `font` token group (`sans`, `display`, `sans-ar`, `display-ar`) and every text token carries its family and role; `gen-theme.mjs` writes them to `theme/tokens.ts` (`font.display`, `font.displayArabic`) and `theme/tokens.css`; `capture.mjs` checks Manrope and Fraunces before shooting. The app still bundles IBM Plex through `@expo-google-fonts/ibm-plex-sans`; the implementation PR swaps it for Fraunces + Manrope (+ Noto Arabic) and reads `font.display` for the display styles.

## 1e. v4b — the blue stays

Owner ruling: keep the blue. The colour tokens of v4 (cream paper, plum brand, amber glow, re-tuned categories) are reverted to the original palette in both themes; everything else from v4 stays — Fraunces for figures, titles, wordmark and verdict word; Manrope for UI; Noto Arabic faces; pill chips; radius 14 / 20 / 28; avatar 14; the `font` token group and per-style families in the pipeline.

## 1f. v6 — the compass in the screens

Owner: "add some Kompas identity in the screens." The brand is a compass ("the heading"), so v6 makes the dial literal wherever the app already draws a ring, a tick or a marker:

- **Compass rose** watermark on the sky (two rings, 60 minor ticks, four cardinal ticks with north in `hero-glow`, the needle), 14 % white, top-trailing behind the hero.
- **Hero CompassRing becomes a dial:** a 36-tick bezel around the ring (every ninth tick longer), a bright **north tick** in `hero-glow`, and a **needle** (the logo's diamond) sitting on the arc at today. 104 px.
- **Needle-shaped ticks:** the pace tick on CategoryTile rings and on every PaceRuler is now the logo's diamond instead of a 2-px line, so "where you should be" is always marked by the same shape as the mark.
- **DayBars:** a small brand needle above today's bar.
- **Breakdown donut:** a faint 48-tick bezel around it.
- **Tab bar:** a 3-px brand **north index** at the top edge above the active tab.

All marks are decorative (`aria-hidden`); nothing conveys information by the mark alone.

## 1g. v7 — blue only

Owner ruling: keep only the light and dark blues. Category tokens become a ladder inside the blue family (navy `#1E3A8A`, Kompas blue `#2557D6`, sky `#0284C7`, indigo `#4F46E5`, petrol `#0E7490`, bright blue `#3B82F6`, slate `#64748B`; dark-mode counterparts lighter). Status (green / amber / red), income (green) and outstanding (red) stay, because they carry meaning. To keep labels readable on the lighter blues, chip and avatar text is the category colour mixed 70 % with ink. Everything else (structure, type, shape, compass marks) is unchanged.

## 1h. Applied to every screen, the Figma export and the references

- **All 62 screens, 20 sheets and 7 dialogs** were swept in English light mode (contact sheets in the session). The identity reaches every screen through the tokens; the first-run Today (`today-setup`) was the one straggler and now uses the sky and the flat hero like the other Today states. The groceries donut got the same bezel as the breakdown donut.
- **Figma plugin** (`prototype/figma-plugin/`): the exporter now sends all eleven text styles with their family per style (display styles in Fraunces, the rest in Manrope) and the Arabic families; `code.js` resolves Fraunces / Manrope / Noto Naskh Arabic / Noto Sans Arabic with sensible fallbacks and picks the largest optical-size instance of Fraunces for the wanted weight; the component list includes FigureTile, PeriodBar, CompassRing, CategoryTile and DayBars. `build.py` rebuilt `figma-plugin/ui.html`. **The push itself must be run by a person in the Figma desktop app** (Plugins → Development → Kompas Push); it cannot be run from this environment.
- **References regenerated**: `design/reference/{en,nl,ar}/<id>.png`, the EN sheets and dialogs, and `en-dark/` — 218 files at 412 × 915, captured with the repo's `capture.mjs` (Manrope and Fraunces verified loaded). From this commit the visual tests measure the app against the new design; every screen will fail until the code catches up, which is the intended signal (AGENTS.md §5 step 5: the code follows the prototype, never the other way round).

Implementation order suggested for the code: font packages (Fraunces, Manrope, Noto Sans / Naskh Arabic) and `font.display` in `MoneyText`/titles → `Chip` pills and radii → `CompassRing`, `CategoryTile`, `DayBars`, `FigureTile`, `PeriodBar`/`StackBar`, `Sky` → Today and its states → Transactions → Insights → Chat → the rest inherit tokens.

## 2. Token and text-style changes (generated into `theme/` and `i18n/`)
- `text/hero` 44/48 → **52/56**, weight 600, letter-spacing −0.02 em; cents 28/500.
- New text styles: `amount-xl` 36/40 600 (Insights headlines), `figure` 22/28 600 (FigureTile, PeriodBar), `kicker` 13/18 500 (labels above figures).
- `text/amount` weight 500 → **600**.
- `radius/hero` 20 → **24**. Hero shadow: `0 18 40 hero-1 30 %` + `0 2 6 hero-1 16 %`.
- New strings (NL key → EN / AR): "nog 11 dagen", "via e-mail", "snacks & drank · 3 bonnen · 23 % van je boodschappen", "Bekijk boodschappen", "Verstuur".

## 3. Components changed or added (prototype `data-component` names)
`HeroNumber` (flat on the sky next to the CompassRing; card variant keeps the head row + pill and glow layers) · **`Sky`** (full-bleed header surface) · **`CompassRing`**, **`CategoryTile`**, **`DayBars`**, **`Breakdown`** donut + ranked legend, **`MiniBars`** (all new) · `QuickAction` (one segmented card) · **`FigureTile`** (new) · `PaceRuler` (10 px track, round dot; rulers live on a card) · `IconButton` (hairline) · `TransactionRow` (one category chip + one status chip, third line for provenance/plan; `review` chip) · **`PeriodBar`** and **`StackBar`** (new) · `CycleSelector` (pill) · `BarPair` (full-width) · `CycleBars` (labelled median, neutral Nibud) · `Donut` (on a card) · `ChatBubble` (mark + figure card + provenance + action) · suggestion pills and `composer`/`send`.

## 4. Checks
- Contrast: hero label 84 % white on `hero-2` ≥ 4.5:1; foot labels 82 % white at 12/16 500; `ink-2` on `sheet`/`paper` unchanged (≥ 5:1).
- Colour jobs: no category colour on an action, no status colour on a comparison or a reference line.
- Touch targets: every new button ≥ 44 px (send 44, quick actions 60, figure tiles ≥ 84, suggestion pills 36 px tall inside a 48 px row — the only one under 44; acceptable for a secondary control, flagged for the code implementation to extend the hit area).
- RTL: figures, stack legend and cycle label are LTR isolates; bubbles use logical radii; the answer mark mirrors.
- Dark mode: all new surfaces use tokens; verified on Today, Transactions, Insights and Chat.
- Drift: `node tools/design-sync/check-drift.mjs` passes (theme and i18n regenerated from the prototype).

## 5. What follows (not done here)
1. Owner review of the prototype (`python prototype/build.py`, open `prototype/kompas.html`), then re-push the Figma frames.
2. Regenerate the reference screenshots (`node tools/design-sync/capture-run.mjs`). Until the screens below are re-implemented, their visual tests will fail against the new references — that is the intended signal.
3. Implement in code, one component at a time, then the screens: `HeroNumber`, `IconButton`, `PaceRuler`, `TransactionRow`, `Chip` (review variant), new `FigureTile`, `PeriodBar`, `StackBar`, `CycleSelector`, `BarPair`, `HealthFigure` unchanged, `ChatBubble` + composer; screens `today` (+ payday, negative, no-payday), `transactions`, `insights`, `insights-category`, `chat`, `chat-empty`. `BasketCompare` (insights-groceries) inherits the new `BarPair` layout.
