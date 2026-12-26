# Kompas — UI & Product Design Specification
## For prototyping the app (Figma / Claude Design / code prototype)

> **Scope:** every screen, component, state, flow, and notification of Kompas — the personal finance assistant. Applies to both the server variant and the phone‑only variant; the UI is identical except where marked **[phone‑only]** or **[server]**.
> **Platform:** Android first, portrait, one‑handed. Reference frame 412 × 915 (Pixel‑class), safe for 360‑wide devices. iOS is a secondary target: same screens, with the small adaptations in §13.
> **Owner/user:** one person, shareable with friends. Nothing personal in brand or default data. Copy examples below are given in Dutch with English in brackets where useful.
> **Date:** 13 September 2026 — **v2**, aligned with the clickable prototype (https://claude.ai/code/artifact/0df0089b-ea26-4ee2-82ca-c5c9e80917c1), the brand board (https://claude.ai/code/artifact/ff580fbb-e0cb-4bb4-b94e-6fe4c785e946) and `docs/brand-guidelines.md`. Where this document and the prototype differ, the prototype wins; record the difference here.
> **Languages:** English (default and source language), Dutch, Arabic (right-to-left). New copy is written in English; Dutch and Arabic are full translations (§2.8). Copy examples below are still given in Dutch where they were written that way; the prototype carries all three sets.

---

## 0. How to use this document

1. Read §1 (direction) and §2 (tokens) first — they decide how everything looks.
2. §3 is the navigation map; build the frame structure from it.
3. §4 is the component library; build these as Figma components/variants before screens.
4. §5 specifies every screen: purpose, layout top‑to‑bottom, components, states, interactions, copy.
5. §6 gives the flows to prototype as clickable paths. §11 lists the exact frames to make first and the demo dataset to fill them with.

Copy rules, state conventions, and accessibility (§7–§9) apply to every screen.

---

## 1. Design direction

### 1.1 What the app is for
The owner opens Kompas to answer one question: **"How much can I spend today without breaking my plan?"** Everything else — transactions, receipts, insights, plan — exists to make that number trustworthy and to help him act on it. Bank apps are rear‑view mirrors; Kompas is the windscreen.

### 1.2 Personality
Calm, factual, on the owner's side. It never nags, never celebrates, never shames. It reads like a good accountant who talks plainly: numbers first, one sentence of context, no exclamation marks. Dutch directness, not app‑store enthusiasm.

### 1.3 Visual concept — *the heading*
Kompas is a compass, and the interface should feel like one: a bright, confident heading on a calm ground. The owner rejected the earlier "paper passbook" restraint as too plain; the direction since 13 September 2026 is **colourful and eye-catching, still easy to use**:

- **Brand blue** carries the identity: the safe-to-spend hero is a gradient card with a glow, primary actions and the Scan button use the same gradient, the active tab sits in a soft-blue pill.
- **Every spending category owns a shade of blue** (see §2.1; blue-only since 24 Sep 2026). The same hue appears on the category chip, the merchant avatar in lists, the pace-ruler fill, the planned-vs-actual bars and the grocery donut, so the owner learns a colour once and reads it everywhere.
- **Status stays green / amber / red** (fine / tight / over) with tinted backgrounds on chips, verdicts and banners. Status is the only colour that carries judgement.
- **Depth is soft.** Figures, lists, confirm cards and banners sit on white cards with one soft shadow; the hero, FAB and primary buttons carry a brand-tinted shadow. Sheets use a scrim plus a top shadow.
- **Icons in tinted tiles** lead every Plan and Settings row; merchant initials in tinted avatars lead every transaction row.

**Refinement of 24 Sep 2026 (light-mode pass on Today, Transactions, Insights, Chat; see `docs/design-audit-2026-09-24.md`):** figures lead every card — a 13 px kicker above, a 22–52 px tabular figure, one line of meta below. Lists and rulers always sit on cards; the paper only carries section headings. Actions are brand blue only (quick actions lost their category tints). Reference lines and comparisons never borrow a status colour. Chat answers are structured: figure, sentence, provenance, one action. **v2 (same day, after owner review):** Today opens on a full-bleed **sky** — brand bar, title and hero on one gradient surface with a curved bottom edge, cards floating over it; the hero sits next to a **CompassRing** (the cycle as a dial); budgets are **CategoryTiles** whose rings carry the pace tick; a **DayBars** chart shows the cycle day by day on Today and Transactions; Insights opens with a full-category **Breakdown** donut; chat answers embed their own charts.

**Identity refresh, 24 Sep 2026 (proposed, pending owner approval):** the owner asked for a new identity, not a polish. The owner keeps **Kompas Blue** and, since the same day, wants **only blues**: category hues are a ladder of blues (§2.1), status colours are the only other accents. The identity moves through type and shape: **Fraunces** for every figure, title, the wordmark and the verdict word, **Manrope** for UI (Noto Naskh / Noto Sans Arabic for Arabic words); chips are pills, cards radius 20, sky and sheets 28. The colour rules (brand · category · status) and the voice are unchanged.

The one memorable element is unchanged: the **safe-to-spend hero number** with the cents at reduced size, now on the gradient card above a **cycle bar** (day 21 of 31 between the two paydays), and the **pace ruler** under every budget: a category-coloured fill against a tinted track, with an ink tick at "where you are in the cycle". The north tick of the logo is that same tick.

### 1.4 Principles
- **Numbers are the interface.** Type hierarchy is built around figures; labels are small and quiet.
- **One column, generous top space.** Sections are separated by whitespace and a section heading; lists live on cards.
- **Colour has three jobs** — brand, category, status — and nothing else is coloured. Debits are plain ink; credits get a "+" sign.
- **Every empty state is an instruction.** It says what to do next and offers the button to do it.
- **Providers are content, not chrome.** Banks, stores, mailboxes and credit providers are rows rendered from a registry; the UI never hardcodes ABN AMRO, Lidl, Gmail or Klarna anywhere except as demo data.
- **Three languages, one layout.** Arabic mirrors the layout; amounts, dates and the logo never mirror.
- **Motion answers the user's action** (a sheet opening, a row confirming) and nothing else. No entrance animations.

### 1.5 What to avoid (explicitly)
All-caps labels; monospace for figures (use tabular lining figures in the main face); status colours used for anything but status; category colours used for the brand; near-black backgrounds in light mode; confetti, streaks, badges, gamification; tinted status backgrounds behind whole rows; a second accent hue competing with brand blue.

---

## 2. Design tokens

Names below are the Figma variable / style names and the CSS custom properties in the prototype (`var(--color-brand)` etc.).

### 2.1 Colour
Collections **Color** (modes Light / Dark) and **Category** (modes Light / Dark). Tints are 12–14 % of the base colour over the surface.

| Token | Light | Dark | Use |
|---|---|---|---|
| `color/paper` | `#F2F4FA` | `#0E1524` | app background |
| `color/sheet` | `#FFFFFF` | `#182238` | cards, sheets, inputs, tab bar |
| `color/rule` | `#E3E7F0` | `#273350` | hairlines |
| `color/ink` | `#141C33` | `#EEF2F9` | primary text |
| `color/ink-2` | `#5A6479` | `#9AA6BE` | secondary text |
| `color/ink-3` | `#9AA3B8` | `#66738E` | placeholders, disabled |
| `color/brand` | `#2557D6` | `#7FA6FF` | actions, links, active tab, focus ring |
| `color/brand-deep` | `#173C9C` | `#3A6FE0` | gradient end, pressed |
| `color/brand-soft` | `#E6EDFF` | `#213258` | tinted backgrounds, secondary button |
| `color/hero-1` → `hero-2` | `#1E3F98` → `#3A6FE0` | `#1C3A8E` → `#3564D2` | hero card, FAB, app icon (135°) |
| `color/hero-glow` | `#7FB0F0` | `#9CC3FF` | hero highlight, logo north tick |
| `color/hero-negative-1` | `#8E1F1A` | `#8E1F1A` | gradient start of the negative hero (→ `color/over`) |
| `color/fine` / `fine-bg` | `#1E9A63` / `#E3F6EC` | `#4CCB8E` / `#153A2C` | status: on track |
| `color/tight` / `tight-bg` | `#D98A00` / `#FFF3DC` | `#F0B24A` / `#3E2E10` | status: ahead of pace, limit reached |
| `color/over` / `over-bg` | `#DA3B34` / `#FDE7E5` | `#F26B62` / `#442023` | status: over limit, at risk |
| `color/camera` | `#0B0F17` | `#0B0F17` | camera viewfinder background (same in both themes) |
| `color/scrim` | ink 45 % | black 60 % | behind sheets |

| Category token | Light | Dark |
|---|---|---|
| `cat/boodschappen` (Groceries) | `#1E3A8A` | `#A5B8FF` |
| `cat/boodschappen-deep` (end of the current-period bar gradient on the category chart) | `#172B66` | `#3A6FE0` |
| `cat/uiteten` (Eating out) | `#2557D6` | `#7FA6FF` |
| `cat/bezorgd` (Delivery) | `#0284C7` | `#38BDF8` |
| `cat/koffie` (Coffee & snacks) | `#4F46E5` | `#A5A7FA` |
| `cat/vervoer` (Transport) | `#0E7490` | `#67E8F9` |
| `cat/kleding` (Clothing) | `#3B82F6` | `#60A5FA` |
| `cat/overig` (Other) | `#64748B` | `#94A3B8` |
| `cat/inkomen` (Income) | `#1E9A63` | `#4CCB8E` |
| `cat/wonen` (Housing, fixed) | `#1E40AF` | `#7F9CF5` |
| `cat/abonnementen` (Subscriptions) | `#4338CA` | `#8B94F7` |
| `cat/verzekeringen` (Insurance) | `#0369A1` | `#7DD3FC` |
| `cat/openstaand` (Outstanding, BNPL) | `#DA3B34` | `#F26B62` |
| `cat/sparen` (Savings goals) | `#2563EB` | `#93C5FD` |
| `cat/potjes` (Provisions) | `#075985` | `#38A3E0` |
| `cat/vers` (fresh, receipt kind) | `#0891B2` | `#22D3EE` |

**Blue-only categories (24 Sep 2026, owner ruling):** every spending category is a shade in the blue family (navy → Kompas blue → sky → indigo → petrol → bright blue → slate); status (green / amber / red), income (green) and outstanding (red) are the only non-blue accents. Chip and avatar text is the category colour mixed 70 % with `ink` so labels stay ≥ 4.5:1 on their 12–14 % tint even for the lighter blues.

Contrast: all text tokens ≥ 4.5:1 on their surface; status and category colours ≥ 3:1 as fills and ≥ 4.5:1 as text on their tint.

### 2.2 Typography
**Two faces since 24 Sep 2026 (identity refresh, proposed):** **Fraunces** (500 / 600 / 700, optical size auto) for figures, screen titles, the wordmark and the verdict word — the editorial voice; **Manrope** (400 / 500 / 600 / 700) for everything else. Arabic: **Noto Naskh Arabic** for titles and the wordmark, **Noto Sans Arabic** for UI; figures stay in Fraunces (Western digits). Tabular lining figures everywhere (Fraunces and Manrope both carry `tnum`). Arabic runs one size step larger at the same role (body 16 → 17, meta 14 → 15), line-height 1.6 for paragraphs.

| Style | Size / line | Weight | Use |
|---|---|---|---|
| `hero` | 52 / 56 | 600 | **Fraunces.** safe-to-spend; cents 28 / 500, same baseline; letter-spacing −0.02 em |
| `amount-xl` | 38 / 42 | 600 | **Fraunces.** Insights headline figures (variable this period, category total) |
| `amount-l` | 28 / 32 | 600 | **Fraunces.** screen totals, sheet headline amounts, the figure in a chat answer |
| `figure` | 24 / 28 | 600 | **Fraunces.** FigureTile and PeriodBar figures |
| `kicker` | 13 / 18 | 500 | the label above a figure ("Saldo", "Variabel deze periode") |
| `title` | 26 / 32 | 600 | **Fraunces.** screen titles, wordmark in the side menu head (21) |
| `section` | 16 / 22 | 600 | section headings (sentence case) |
| `body` | 16 / 24 | 400 | rows, paragraphs (row names 500) |
| `amount` | 16 / 24 | 600 | amounts in rows |
| `meta` | 14 / 20 | 400 | secondary lines, dates, labels |
| `small` | 12 / 16 | 500 | chip text, axis labels |

No letter-spacing changes except the hero (−0.02 em), `amount-xl` (−0.01 em), titles and the wordmark (−0.02 em). No all-caps.

### 2.3 Spacing, shape, elevation
- 4-pt grid. Screen padding 20. Row height 56 (two-line rows 64). Section gap 32. Sheet padding 24. Card padding 16 (lists 4 / 16).
- Radius: buttons and inputs 14 · chips 14 (pills) · tiles 12 · avatars 14 · cards 20 · hero 28 · sheets 28 (top corners) · pills (filter chips, cycle selector, search field, suggestion chips, composer) fully round · app icon 22 %.
- Elevation: `shadow/card` `0 1 2 ink 5 % + 0 8 24 ink 7 %` on cards, banners, confirm cards, icon buttons; `shadow/button` brand 28 % under primary buttons; `shadow/fab` brand 38 %; `shadow/sheet` `0 -12 40 ink 18 %` above bottom sheets (the same in both themes); `shadow/knob` `0 1 2 black 20 %` under the switch knob (the same in both themes); hero `0 18 40 hero-1 30 %` + `0 2 6 hero-1 16 %`. Header icon buttons carry a `rule` hairline instead of a shadow. Dark mode uses black-based shadows (except `shadow/sheet`).

### 2.4 Iconography
Lucide icons, stroke 1.75; 20 px in rows, 24 px in the tab bar (active tab: 2.0 stroke in a 48 × 30 soft-blue pill). **Tile**: 36 px, radius 10, icon in its category colour on a 14 % tint; leads Plan and Settings rows. **Avatar**: 40 px, radius 13, merchant initials (600, 13 px) in the category colour on a 14 % tint; income avatars are solid green with white initials. Icons never appear without a label except in the tab bar, FAB and header icon buttons.

### 2.5 Motion
Unchanged: sheet 220 ms ease-out; row confirm 180 ms collapse; hero count-up 300 ms after sync; reduce-motion → 0.

### 2.6 Money & date formatting
Each language by its own rules (English first, 27 Sep 2026; replaces "`nl-NL` in all languages" of 13 Sep): English `€1,234.56` · `−€12.50` · `24 Sep 2026` · `14:02`; Dutch `€ 1.234,56` · `− € 12,50` · `24 sep 2026` · `14:02`; Arabic `١٬٢٣٤٫٥٦ يورو` · `−١٢٫٥٠ يورو` · `٢٤ سبتمبر ٢٠٢٦`, with Arabic‑Indic digits unless the owner chose Latin (the digits setting, `auto` by default, is Arabic's own: §5.40). The table is `NUMBER_FORMATS` in `prototype/parts/9-i18n.html` → `i18n/numbers.json` (decimal and group marks, currency label and place, sign spacing, default digits); the app formats through `src/lib/money.ts` / `src/lib/dates.ts` with it. The prototype's text, the dictionaries and the rules write every number in one **source notation** (`€ 1.234,56`, Dutch's own); each language shows its own. Cents always in hero, rows and sheets; whole euros on chart axes and rulers. Negative amounts never show a minus in lists; credits show `+€3,300.00` / `+ € 3.300,00` / `+٣٬٣٠٠٫٠٠ يورو`. Dates: relative within ±7 days ("today / vandaag / اليوم"), otherwise `12 Sep` / `12 sep` / `١٢ سبتمبر`. In Arabic every amount — sign, number and `يورو` — sits in one left-to-right isolate (LRI…PDI), the sign carries an Arabic letter mark before it and a no-break space joins `يورو`, so "٣١٢ يورو من ٤٨٠ يورو" never flips or splits. Identifiers (IBANs, bank descriptions, URLs, order numbers) keep Latin digits. Amount fields read any convention (§4 AmountInput).

### 2.7 Brand
- **Name:** Kompas (كومباس in Arabic). Store name "Kompas – safe to spend". Tagline: *Know what you can spend today.* / *Weet wat je vandaag kunt uitgeven.* / *اعرف كم تستطيع أن تنفق اليوم.* Line on About: *Your data is stored on this phone, not on a server of Kompas.*, and under it *What goes to services you switch on is listed under Assistant.* (25 Dec 2026; "Your data stays on your phone" was untrue as soon as a service is switched on)
- **Mark (direction C, "Dial"):** a ring (r 8.2 on a 24 grid, stroke 1.5) with a bright glow tick at north (2.2 stroke) and a floating needle (`M12 6.6 13.9 12 12 17.4 10.1 12Z`); faint side ticks at E / S / W drop away below 24 px. Variants: app icon (white on the hero gradient tile), on dark (brand blue on ink), on light (brand blue on paper), mono (ink or white). Clear space = ring diameter; minimum 16 px mark, 96 px lockup. Never mirrored, rotated, recoloured or shadowed (the tile carries the shadow).
- **In the app:** the mark and wordmark live in the side menu's head (30 px mark on the gradient tile + "Kompas" wordmark 18 / 600), the first-run screen and About; there is no brand bar (Clarity C2, 10 Oct 2026: the area header carries the title instead). The About screen shows the stacked lockup and the promise line.
- Full rules in `docs/brand-guidelines.md`.

### 2.8 Languages and right-to-left
English is the default; Dutch and Arabic are peers. First launch follows the phone language when supported. Arabic sets `dir=rtl` on the app: layout, chevrons, pace-ruler fill, the hero cycle bar, tab order and time axes mirror; the brand mark moves to the reading-start side; amounts, dates, IBANs and the needle never mirror. English is the source language (English first, 27 Sep 2026): new text is written in English in the prototype, and its Dutch and Arabic go in the `NL` and `AR` dictionaries, keyed by the English (the anchor lines in `prototype/parts/10-extra-i18n.html`, `AGENTS.md` §3). Pattern rules match the English sentences the app composes at runtime ("seen 3×, last 11 Sep", "€ 312 of € 480", the Check verdict) and produce Dutch (`RULES`) and Arabic (`AR_RULES`). Voice per language: EN plain and direct; NL informal "je", no "helaas / weer / nog steeds"; AR Modern Standard Arabic, no exclamation marks, no religious formulas.

---

## 3. Navigation map

```
Bottom tab bar (5 tabs, labels always visible) + the + button (floating, bottom-end)
┌─────────┬─────────┬─────────┬──────────┬────────────┐
│ Today   │ Money   │ Plan    │ Agenda   │ Shopping   │      [+]  on Today, Money, Plan, Agenda
└─────────┴─────────┴─────────┴──────────┴────────────┘
Area header (every area root): Menu · Profile (opens Settings) · area title · Inbox (bell with count) · Assistant
Menu (side, unique links): Money: Transactions, What changed · Plan: Income, Fixed costs, Outstanding, Budgets, Savings, Shared, Wishes · Shopping: Products, Shops · Settings: Sources, Household
+ ┬─ Scan a receipt · Cash payment · Appointment · Reminder or to-do · Can I afford it?
  └─ Fixed cost or income ── Add to your plan: Fixed cost · Income
(The pre-Clarity map below is kept for the screens not yet redrawn; the section 5.x names are legacy until C3.)

Today ─┬─ Check sheet (pre-purchase)      ─ Wish sheet ─ Cash sheet
       ├─ Weekly review (full screen)
       ├─ Transaction detail
       └─ Setup checklist (first run)
Transactions ── Transaction detail ── Category picker sheet ── Link receipt sheet
Scan ── Camera ── Processing ── Receipt review ── Receipt detail
Plan ─┬─ To confirm (queue: fixed costs · income · mail senders) ─ Candidate edit sheet
      ├─ Income ── edit sheet
      ├─ Due
      ├─ Fixed costs (commitments; with an end date; yearly and quarterly) ── detail/edit
      ├─ Savings (Buffer, goals, Health) ── goal edit
      ├─ Budgets ── Proposal ── What-if
      ├─ Wishlist ── decide sheet
      ├─ Liabilities (Klarna: paths, purchases with plans) ── edit · add purchase   [F33/F34]
      └─ Contracts ── edit
Money ─┬─ What changed · Transactions · Receipts · Accounts and balance · Product prices   [C5]
Insights ─┬─ Categories (per category history)
          ├─ Groceries ── Subcategory ── Product (patterns)      [F35]
          └─ Health
Inbox ── alert → deep link to relevant screen
Chat
Settings ─┬─ E‑mail (mailboxes, senders, discovery queue) ── connect (system browser OAuth)
          ├─ Banken (connections list) ── Voeg bank toe (ASPSP picker) ── consent (system browser) ── callback ── account toggles
          ├─ Bonnen (sources from registry) ── per-source login (WebView / token / e-mail) · Voeg winkel toe
          ├─ AI provider (per task)
          ├─ Import CAMT
          ├─ Backup & restore
          ├─ Notifications (quiet hours, mute)
          ├─ Language & theme (EN / NL / AR · light / dark / system · digits)
          ├─ Diagnostics (sync runs) ── Log viewer
          └─ About (lockup, promise, version)
Deep links: kompas://today · kompas://tx/{id} · kompas://purchase/{id} · kompas://plan/liabilities · kompas://insights/groceries · kompas://settings/mail · kompas://receipt/{id} · kompas://plan/confirm ·
            kompas://plan/wishlist/{id} · kompas://review · kompas://inbox · kompas://settings/bank
```

**Area header (`AreaHeader`, Clarity C2, 10 Oct 2026; Clarity spec section 1).** Every area root (Today and its states, Money, Plan and its empty state, Agenda and its states, Shopping) has one header: the menu button (`i-menu`, `.icon-btn`, label "Menu", 40 px, the app gives it a 48 dp hit area) first, then the profile button (`i-user`, label "Settings", opens Settings), the area title (`title`, Fraunces; Today shows its sync line in the sky instead of a title), and at the end the Inbox bell (`i-bell`, unread count as `count`, label "Inbox, N unread") and the Assistant button (`i-sparkle`, label "Assistant"). Pushed screens keep the back header. Inbox and Assistant are reached only here; Settings only through the profile button.

**Tab bar (`TabBar`).** Five tabs in this order, icon 24 px + label always visible, on one line (it grows with the text size to 1,4 times, what fits the narrowest phone): Today (`i-sun`), Money (`i-tx`), Plan (`i-plan`), Agenda (`i-calendar`), Shopping (`i-cart`). Every screen belongs to exactly one tab (`data-tab`); a pushed screen keeps its area's tab active.

**+ button (`Fab`, `fab-plus`).** A 56 px circle (brand gradient, white plus, `shadow/fab`) 16 px from the end edge and above the tab bar, on Today, Money, Plan and Agenda (screens with `data-fab`); Shopping has none (its own add row adds an item). The scroll area pads its bottom by the button height + 32 px so the last content scrolls clear. It opens **Sheet/Plus** "Add" (`sh-plus`) with six rows, each a `tile` + label + chevron: Scan a receipt (opens the scan flow), Cash payment (`sh-cash`), Appointment and Reminder or to-do (both `sh-task-add`), Fixed cost or income (`sh-plus-plan`), Can I afford it? (`sh-afford`). **Sheet/PlusPlan** "Add to your plan" (`sh-plus-plan`) has two two-line rows: Fixed cost ("A cost that repeats, like rent", `sh-candidate`) and Income ("Regular money in", `sh-income`). The old QuickAction card (Check, Wish, Cash) is gone; its actions live in the + sheet.

**Side menu (Sheet/Menu, `sh-menu`; owner, 10 Oct 2026: kept, as unique links and not collapsed).** The menu button opens a panel from the start edge (left in NL/EN, right in AR): `min(300px, 84%)` wide, full height, `sheet` surface and shadow, `radius.sheet` on the end corners only, the sheet scrim, `dur.sheet` slide; `role="dialog"`, `aria-modal`, label "Menu". Head: mark + wordmark. Body: a `nav` labelled "Pages" with four groups as plain headings (`role="heading"`, 13/18 semibold `ink-2`), always open: no chevrons, no collapsing, no count sums. It lists only destinations the tab bar and header do not reach, each once, with no row for an area root, the Inbox, the Assistant or the Settings hub. Rows are 48 px, icon + label, `radius.button`, `data-screen` = the frame id; the current screen's row is `brand-soft` with `brand` text and icon and `aria-current`. The 13 rows:

| Group | Row (EN) | Frame id |
|---|---|---|
| Money | Transactions | `transactions` |
| Money | What changed | `money-changed` |
| Plan | Income | `plan-income` |
| Plan | Fixed costs | `plan-fixed` |
| Plan | Outstanding | `plan-liabilities` |
| Plan | Budgets | `plan-budgets` |
| Plan | Savings | `plan-savings` |
| Plan | Shared | `sharing-split` |
| Plan | Wishes | `plan-wishlist` |
| Shopping | Products | `insights-groceries` |
| Shopping | Shops | `stores` |
| Settings | Sources | `settings-sources` |
| Settings | Household | `settings-sharing` |

What changed replaced the three rows Leaks, Rising and Compare periods (C5); in C6 the Savings row opens `plan-savings`; the menu rows and `src/navigation/features.ts` change in the same task. The structure audit (`tools/clarity/audit.mjs structure`, rules in `tools/clarity/menu-rules.mjs`) pins the menu button on every area root, the always-open groups and this row table.

**Settings (`s-settings`, the profile button).** Rows: Sources, Assistant, Household, Notifications, Backup, Language, About, Diagnostics. **Settings, Sources** (`settings-sources`) holds every input as a row with its last update and what it brought: Bank, Statement import, Shop apps, E-mail, Scan; then "Not placed yet" (No category yet, with its count, opens Transactions) and Accounts (current and savings account with IBAN tail, update time and balance). It replaces the Today bank banner's setup role and the separate Settings rows.

**Names (Clarity spec section 2).** One name per idea on every screen: Transaction, Receipt, Shop, Product, Period, Left to spend, Income, Fixed cost, Outstanding, Due, Budget, Savings, Can I afford it?, Wish, Agenda, Inbox, Assistant, Household, Your share (Dutch and Arabic in the Clarity spec table). `tools/clarity/audit.mjs names` fails on a banned word (cycle, commitment, candidate, provision, liability and the rest of `tools/clarity/names-ban.json`) outside the allow list.

Tab bar labels are always visible (no icon-only tabs). The + button opens the Add sheet (above); there is no centre Scan tab.

---

## 4. Component library

Build these as components with the listed variants/states. Names are the Figma component names.

**AreaHeader** — menu button, profile button, area title, Inbox bell (with count) and Assistant button; tops every area root. Pushed screens use the back header. (Replaces BrandBar and BrandMini, Clarity C2.)

**Card** — `sheet` surface, radius 16, `shadow/card`; wraps figures, lists, tables and charts. Lists inside a card keep hairlines between rows.

**Tile** / **Avatar** — see §2.4. Avatar variants: category colour · income (solid green) · unknown (ink-3).

**Dialog** — centred card for destructive or consent actions: title (`section`), one sentence of consequence, two buttons with the safe choice as a secondary button and default focus, the destructive one as red text. Used for: bank disconnect, mailbox disconnect, restore backup, delete receipt, fixed cost inactive, bank consent hand-off.

**RankedRow** — spend-tree row: name, share bar (80 × 6, category colour) + share %, total, delta vs previous period coloured tight (up) / fine (down), optional "discretionair" chip, chevron. A trailing "Zonder bon" row in ink-3 makes the list sum to the bank total. On Money and What changed (C5) the delta is plain `ink-2`, never a status colour, and is left out when nothing changed; the second line is the share (category), the category chip (shop), the category chip and "6× bought" (product) or "Last period € 36,00" (Compare). A list that mixes categories always shows the chip, so two "Other" rows, or one product bought in two categories, are told apart. The amount and its delta share one end edge, in both directions.

**LeakRow** — a badge (the shop's letter, or the receipt icon for the receipt kinds), the name (wraps, never cut), the visits and usual amount, one short reason; at the end the total over its sparkline. The meta never repeats the shop's name; the receipt kinds have "Snacks and drinks from 3 receipts" and no reason line.

**ReceiptRow** — shop, "day · source", and at the end the total over a chip: "Linked" with a check icon, or "Not linked yet" without one; both chips are neutral, since status colours are for budgets. A refunded receipt is struck through with a "refunded" chip.

**CoverageBar** — "Met bon 78 % van de uitgaven" progress plus the "€ 69 zonder bon" hint.

**BasketCompare** — per store: name, coverage %, basket cost; shown only when coverage ≥ 60 %.

**Narration** — card with the tool chips ("opgezocht: …") and ≤ 8 sentences of LLM prose; on What changed (under Compare), Weekly review and Inbox on cycle close.

**SenderCard** — ConfirmCard variant for mail discovery: avatar, "Afzender toevoegen? bol.com", address · subject · date, Toevoegen (primary) / Blokkeren.

**LiabilityCard** — provider avatar, active paths ("bank ✓ · e-mail ✓ · PSD2 –"), balance, next instalment, last payment, actions Saldo aanpassen / Aankoop toevoegen.

**PurchasePlan** — block on a pending purchase: plan ("Betaal in 3 delen"), instalments, next due, order number.

**ReviewCard** — Sunday card on Today: tile, "Weekoverzicht klaar", "2 minuten · 4 transacties om in te delen".

**AspspPicker** — searchable bank list with tiles, ABN AMRO pinned first, "al gekoppeld" chip.

**LogViewer** — monospace card, always LTR, filter chips (Alles / Fouten / Bank / Bonnen / AI), errors in `over`.

**MoneyText** — props: `cents`, `size` (hero | l | m | meta), `sign` (none | plus). Renders `€ 1.234,56` with tabular figures; hero variant renders cents at 26 px on the same baseline. Never wraps.

**Sky** — the header surface of Today and its states: no screen title (the area header and the active tab name the screen), the SyncStatus line directly under the area header; a **compass rose** watermark (two rings, 60 ticks, cardinal ticks with north in `hero-glow`, the needle; white 14 %) top-trailing behind the hero; the screen background is `hero-1`; inside the scroll a `sky-bg` layer (gradient `hero-1 → hero-2` at 160°, two glows, radius 0 0 32 32) ends 44 px under the hero, so the first card overlaps its curved edge. The area header turns white, icon buttons become glass (white 14 % fill, white 22 % border). Negative state: `hero-negative-1 → over`.

**CompassRing** — SVG progress ring, stroke 6–9 px, round caps, track = colour at 16 %; optional **pace needle** (the logo's diamond, long axis radial, centred on the ring at the elapsed fraction, `ink`). **Dial** variant (hero, 104 px, white on the sky): a 36-tick bezel outside the ring (every ninth tick longer, white 28–45 %), a 3-px **north tick** in `hero-glow` at the top, and a `hero-glow` **needle** on the arc at today; "11 / dagen" inside. CategoryTile: 56 px, pace needle in `ink`, "65 %" inside.

**CategoryTile** — Card, two per row: ring (fill = spent ÷ limit in the category colour; `tight` / `over` colour when the status says so; tick at elapsed) with the status chip beside it, category name (15 px 500), "**€ 312** van € 480" (18 px 600). Over: ring in `over` and the chip reads "+ € 6". Tap → Insights category.

**DayBars** — Card: kicker "Uitgaven deze periode", period total (`figure`), "€ 31 per dag gemiddeld" right; 31 bars (one per cycle day, brand 42 %, today solid brand, days above the daily allowance in `tight`, zero days and remaining days as 3-px stubs); a dashed `brand` **allowance line** with a `brand-soft` label ("€ 37 per dag") at its end, or at its start when today is under the label (from about 72 % of the period on, sooner with larger text); a small `brand` needle above today's bar, behind the label; axis with cycle start, "vandaag" under today's bar, cycle end.

**MiniBars** — inside a chat answer figure: up to five rows of name · bar (category colour) · amount, scaled to the largest.

**HeroNumber** — **flat** variant on the sky (no card, 52 px figure; head row = label + the "Hoe is dit berekend?" pill; meta below; CompassRing at the trailing side with "dag 21 van 31" as its caption). Card variant (WhatIfResult, design-system page): gradient card (`hero-1 → hero-2`, radius 24, a `hero-glow` glow top-trailing and a `brand-deep` glow bottom-leading) with a head row (label left, a glass pill "Hoe is dit berekend?" right — the pill is the visible affordance, the whole card opens the sheet), MoneyText(hero), `meta` line (15 px), an 8-px **cycle bar** (white fill + 16-px dot at elapsed fraction) and a foot row in 12/16 500 at 82 % white (cycle start · "dag 21 van 31" · payday) ("€ 37 per dag, nog 11 dagen tot salaris"). States: normal · no‑payday (shows "Stel je salarisdag in" as an action link instead of the meta line) · negative (number in `over`, meta becomes "Je zit € 84 onder nul deze periode").

**PaceRuler** — the signature component. Rulers always sit on a Card with hairlines between them. A 10-px track tinted with the category colour, an 8-px round category dot before the label, a solid category-colour fill (tight → `tight`, over → `over` at 100 % on an `over-bg` track) from 0 to `spent/limit`, and the `ink` **pace needle** (the logo's diamond, 9 × 18) at `elapsed` (fraction of cycle passed). Right‑aligned MoneyText `spent` of `limit` in `meta`. Variants: with label (category name left) · compact (no label, used in rows). States: fine · tight · over (fill turns solid status colour when over; fill extends to 100% and a small "+ € 32" appears after the limit).

**TransactionRow** — 56/64 px, always inside a Card (day groups on Transactions are one card per day). Left: merchant display name (`body`), second line `meta`: date, **one** category chip (small), the "Klarna" chip for BNPL purchases, and at most **one** status chip; — only when more than one account is connected — the account short name ("ABN", "bunq") in `meta`. Provenance and plans go on a quiet third line in `meta`: "via e‑mail · 3 × € 34,33 · volgende 5 okt". **Pending purchase** variant (from e‑mail, no bank match yet): merchant from the e‑mail, amount, second line with the category chip and an "in afwachting" (`tight`) chip, third line "via e‑mail"; the name and amount stay in `ink` like any other row (the chips carry the state, as the prototype renders it). Once matched it becomes a normal row whose merchant name is the real shop (not "Mollie Payments"). Refunded purchases show a "terugbetaald" chip and are struck through. Right: MoneyText(amount). Optional receipt icon (16 px, `ink-3`) when a receipt is linked; optional "?" chip (`review` variant: dashed `ink-3` hairline, no fill) when `needs_review`. States: default · needs review · matched to commitment (shows commitment label instead of category) · income (+ sign).

**ReceiptItemRow** — 48 px. Left: item name (`body`), `meta` qty if > 1. Middle: kind chip (small; staple / vers / snack / drank / alcohol / kant‑en‑klaar / huishouden / verzorging / non‑food). Right: MoneyText. Discount lines render in `ink‑2` with "korting".

**Chip** — 28 px, radius 8, `small` 500. Variants: category (category colour on its 12 % tint) · status (status text on `status‑bg`) · kind (same as category) · count (e.g. "3 te bevestigen") · review ("?", dashed hairline) · **filter** (36 px pill, `sheet` fill, `rule` border; pressed: `brand-soft` fill, `brand` text).

**ConfirmCard** — used in the Plan "To confirm" queue and the Inbox for candidates. Content: what was detected (merchant, cadence, amount, "gezien 7×, laatste 3 sep"), suggested category chip, two actions: **Bevestigen** (primary) and **Negeren**; tap opens the edit sheet. Supports swipe right = confirm, left = dismiss; on swipe the card collapses.

**AlertRow** — Inbox item. Left: 8‑px dot in severity colour (info = `ink‑3`, warn = `tight`, critical = `over`). Title (`body`), one‑line detail (`meta`), time. Tap navigates; long‑press shows "Markeer als gelezen". A question alert (§5.22's pay‑later question) carries small actions under its detail and is not tappable itself.

**SectionHeader** — `section` text, optional 13 px `ink-2` note after it ("nog 11 dagen"), optional trailing action link ("Alles" / "Bewerken"). No divider above; 28‑px space above.

**ListRow** — generic settings/plan row: label, optional value right (`meta`), chevron. 56 px.

**Sheet** — bottom sheet with 20‑px radius, drag handle, title (`title`), content, sticky primary button. Scrim `ink` 40%.

**PrimaryButton / SecondaryButton / TextButton** — 48 px; primary `action` fill with white text; secondary `sheet` fill with `rule` border; text button `action` text. Labels are verbs: "Bevestigen", "Opslaan", "Koppel bank", "Scan bon".

**QuickAction** — removed in Clarity C2. Check, Wish and Cash moved into the + button's Add sheet (Can I afford it?, Fixed cost or income, Cash payment).

**FigureTile** — Card with kicker (`kicker`, `ink-2`), figure (`figure`), an optional 6-px **mini track** (single fill, or segments for parts of a whole) or Sparkline, and one or two meta lines (13 px, `ink-2`, may hold a status chip). Today: Saldo (7-day balance sparkline, "2 rekeningen ›"), Vaste lasten (paid-so-far track in `cat/wonen`, "€ 680 van € 1.830 betaald", "Huur, 24 sep" + status chip), Openstaand (two-segment track in `cat/openstaand`, "Klarna · Zalando € 103 · Coolblue € 309"). Variants: **wide** (full width, the meta and a trailing brand link such as "2 rekeningen ›" on one row) · half (two per row). Today uses wide for Saldo, then Vaste lasten and Openstaand side by side.

**PeriodBar** — Card on Transactions: kicker "Variabel deze periode" left, the period total (`figure`) right, then a **StackBar**.

**StackBar** — a 10-px bar split proportionally per category (2-px gaps, category colours) with a legend of the three biggest ("Boodschappen **€ 312**"). Used under the Transactions PeriodBar and in the Assistant.

**PeriodPicker** (was CycleSelector) — 44-px pill (`sheet`, `shadow/card`): two 32-px round `paper` buttons (‹ ›) and between them the period ("24 Aug – 23 Sep", 14 px 500, a small chevron down), which opens Sheet/Period; its accessible name is "Choose a period" and the range. The arrows step one period; an arrow that leads nowhere is at 35 %. Under it, only while the period is open and the page compares: "Compared with the same days last period" (`meta`, `ink-2`, centred). A page compares only when the bank history covers all the compared days. Every Money page with a picker shows the same chosen period.

**ScopeChips** — All · Mine · Shared (filter chips), only in a household. They filter the figures and By category.

**FigureRow** — a button with a label, its figure (`figure`) and the change under it ("+ € 120 compared with last period", `meta`, `ink-2`, left out at zero). Quiet rows that belong to it follow below (Fixed and Variable under Out, Saved under Kept). A tap opens Sheet/Explain.

**DueRow** (C6) — 64 px, on a Card, no tile: the name; "24 Sep" and a small neutral chip `Certain` or `Likely`; at the end the amount over "Left after € 3.616,23" (`meta`, `ink-2`); that column takes at most 55 % of the row and wraps at large text, so the name stays readable. When the balance does not cover it, a small `over` chip "Not enough" takes the place of that line. A notice deadline reads "8 Oct · Notice deadline" and has nothing at the end. No status colour on Certain or Likely.

**ComingUp** (C6) — SectionHeader "Coming up" with `All` (opens the Agenda) and one Card with the next three Agenda items: a payment as a DueRow with only its amount at the end, an appointment or to-do with its day and time. Not drawn when nothing is ahead.

**AmountInput** — large numeric input (`amount‑l`), `€` prefix, decimal keypad, cents optional. Reads what is typed in any convention: `12.50` or `12,50`, thousands grouped either way (`1,284.50`, `1.284,50`), Arabic‑Indic or Persian digits with `٫` and `٬`; a lone `.` or `,` followed by exactly three digits is read by the app language (its group mark groups thousands; its decimal mark would give three decimals, so the field waits for a correction). `src/lib/parseAmount.ts`. A pre-filled value is in the owner's notation without the currency or grouping (`3300.00` / `3300,00` / `٣٣٠٠٫٠٠` with the digits setting; `prefillAmount`, the prototype's `amountInputText`), so it reads back as typed. Used in Check, Wish, Cash, and all edit sheets.

**CategoryPicker** — sheet with search field and grouped list (Inkomen / Vaste lasten / Variabel / Sparen / Overboeking); selecting shows a one‑line note "Ook toepassen op 14 eerdere transacties van Albert Heijn" with a toggle (default on).

**Sparkline** — 6 or 12 points, 1.5‑px `ink‑2` line, no axes, optional last‑point dot. Used in What changed, a product's prices and Health.

**BarPair** — two bars per row, full width (now only a product's price per shop in Shopping): row 1 is the category dot + label left and "**€ 312** van € 480" right (plus the "+ € 6" `over` chip when over); row 2 is a 10-px planned track (category colour at 16 %) with the actual fill on top (category colour; `over` when it passes the planned length). Hairlines between pairs; the list sits on a Card.

**ChatBubble** — user: gradient bubble (`brand → brand-deep`, radius 20, 6 px on the trailing bottom corner, 15 px text, `shadow/button`), right-aligned, max 84 %. Assistant: the 28-px Kompas mark leading a plain column on `paper` — an **answer figure** Card (MoneyText(l) + one 13 px meta line) when the answer carries a number, the prose (`body`), a provenance line (12 px `ink-3`, search icon, "opgezocht: bonnen deze periode") and at most one action link ("Bekijk boodschappen ›"). Suggested prompts are 36-px `brand-soft` pills in a horizontal row above the composer; on the empty screen they are Card rows with a chat tile. Composer: 48-px pill input + 44-px round gradient send button (`aria-label` "Verstuur").

**SyncStatus** — header element: "bijgewerkt 14:02" (`meta`); while syncing shows a 16‑px spinner and "bijwerken…"; on error shows "niet bijgewerkt" in `over` with tap → Diagnostics. **[phone‑only]** also shows "bank: 2 van 4 vandaag" in Diagnostics, not here.

**EmptyState** — icon (24, `ink‑3`), one sentence (`body`), one button. Never more than that.

**Banner** — full‑width `sheet` block at the top of Today for setup steps and warnings; one line of text + one action; dismissible only when the condition is resolved.

**NotificationCard** (design only) — how a system notification looks: app name, title ≤ 40 chars, body ≤ 90 chars, one action button max.

---

## 5. Screens

Each screen: purpose · layout (top → bottom) · states · interactions · copy. Header pattern everywhere: title left (`title`), SyncStatus beneath it on Today only, icons right.

### 5.1 First run — Setup checklist (Today before the first import)
Purpose: get from empty to useful without a wizard, in the redesign's language (owner request 27 Sep 2026: the
stacked banners and the empty "—" hero read as an older design). Frame `today-setup`, component `SetupChecklist`.
```
┌────────────────────────────────────────────┐
│ Kompas                           🔔  💬  ⚙ │  sky header, as Today
│ nog niet bijgewerkt                          │
│ Aan de slag                        ╭───╮     │  SetupHero: label, "Welkom bij Kompas" (title,
│ Welkom bij Kompas                  │ 1 │     │  Fraunces), "Nog N stappen"; CompassRing counts
│ Nog 3 stappen                      ╰van 4    │  the steps done (fraction done/4)
│ ┌────────────────────────────────────────┐ │
│ │ Kompas instellen              1 van 4   │ │  card; mini-track = done/4
│ │ ◉ Transacties importeren                │ │  next step: brand ring dot, sub line,
│ │   CAMT.053 of MT940 van je bank         │ │  the one primary button
│ │   [        Kies CAMT‑bestand        ]   │ │
│ │ ✓ Salarisdag instellen           24e    │ │  done: brand tick, ink‑2 title, its value
│ │ ○ Back‑up instellen                  ›  │ │  open: ink‑3 ring, chevron, whole row taps
│ │   Na 7 dagen verplicht                  │ │
│ │ ○ Bank koppelen                      ›  │ │
│ │   Optioneel · automatische updates      │ │
│ └────────────────────────────────────────┘ │
│  Na het importeren zie je hier je vrije     │  one quiet line; no empty hero, no empty Budgets
│  ruimte en budgetten.                       │
└────────────────────────────────────────────┘
```
Steps, in order: 1 import → Settings → Import; 2 payday → Sheet/IncomeEdit (done when the payday is set; value
= the day, "24e"; sub before that = the detected salary when there is one); 3 backup **[phone‑only]** → Settings →
Backup (done when a folder and passphrase are set; value "Aan"); 4 bank (optional) → Settings → Bank (done when a
connection exists; value = the bank's name). The next step is the first open one; it alone carries the primary
button. After the first import Today switches to the data layout (§5.2); unfinished steps return there as the
existing banners (confirm fixed costs, bank with "Later", backup — `tight` after 7 days). The AI key is not a step:
rules work without it and Settings → AI says so.

### 5.2 Today (Vandaag)
Purpose: answer "how much can I spend today" and surface what needs attention.
The hero meta line is **safe‑to‑spend ÷ days left, floored to whole euros** (phone spec §11.2): € 412,30 ÷ 11 = € 37,48 → "€ 37 per dag". There is no `heroPerDayEuros` shortcut — it is always derived.
```
┌────────────────────────────────────────────┐
│ Vandaag                          🔔3  💬  ⚙ │
│ bijgewerkt 14:02                            │
│                                              │
│ Vrij te besteden                             │
│ € 412,30                                     │  ← hero, cents at 26 px
│ € 37 per dag, nog 11 dagen tot salaris       │
│                                              │
│ [ Check ]  [ Wens ]  [ Contant ]             │  ← (QuickActions removed: use the + button)
│                                              │
│ Saldo € 1.812,40  (gisteren)  2 rekeningen › │
│ Vaste lasten nog te betalen  € 1.150,00      │
│ Huur, 24 sep                      op schema  │  ← next commitment + risk chip
│ Openstaand (Klarna)  € 412,00                │  ← only if liabilities
│                                              │
│ Budgetten                                    │
│ Boodschappen   ──────●────  € 312 van € 480  │  ← PaceRuler rows
│ Uit eten       ────────●──  € 96 van € 90    │     (over → solid red, "+ € 6")
│ Vervoer        ───●───────  € 41 van € 120   │
│                                        Alles │
│                                              │
│ Te bevestigen  [3 vaste lasten] [2 bonnen]   │  ← chips → Plan / Scan review
│                                              │
│ Laatste transacties                          │
│ Albert Heijn        gisteren   Boodschappen  │
│                                    € 67,42   │
│ …                                       Alles│
└────────────────────────────────────────────┘
```
States: no payday (hero replaced by action link) · negative safe‑to‑spend (hero in `over`, meta explains) · syncing (SyncStatus spinner, content stays) · stale (SyncStatus "niet bijgewerkt sinds 3 dagen" in `tight`) · payday (a Banner: "Salaris ontvangen. Zet € 250 apart voor Buffer." with `Open ABN AMRO` and `Gedaan`) · Sunday (Weekly review card above budgets: "Weekoverzicht klaar, 2 minuten" → 5.15) · income missing (Banner in `over`: "Salaris nog niet ontvangen (verwacht 24 sep)").
Layout since 24 Sep 2026 (v2; the BrandBar became the AreaHeader and the QuickAction card moved into the + button in Clarity C2): Sky with AreaHeader, title + SyncStatus, banners, the flat HeroNumber + CompassRing · QuickAction card overlapping the sky edge · FigureTiles: Saldo (wide, "2 rekeningen ›"), then Vaste lasten nog te betalen (with "Huur, 24 sep" + status chip) and Openstaand (Klarna) side by side · DayBars card · "Budgetten · nog 11 dagen" as a 2 × 2 CategoryTile grid (Boodschappen, Uit eten, Vervoer, Kleding) · "Te bevestigen" as two ListRows (bank tile "3 vaste lasten", receipt tile "2 bonnen") · "Laatste transacties" card.
**Large text** (Android's own setting; `lib/bigText.ts`): an amount never breaks inside the number or the currency word: it stays on one line and gets smaller where it does not fit, down to half. From 130 % on the tiles that stand side by side stand below each other. The pill "How is this calculated?" grows with its text; what is in the dial, in a category's ring and in the red count grows only a little, for those have one size.
Balance row: with one account shows the IBAN's last 4; with several, "N rekeningen ›" opens a sheet listing each included account (bank logo, name, masked IBAN, balance, as‑of) and a link "Rekeningen beheren" → Settings → Banken.
Interactions: pull‑to‑refresh → forced sync (if bank cap reached, toast "Banklimiet bereikt, morgen weer"); tap hero → explanation sheet (`sh-explain`, §5.42: income this period − fixed costs − yearly fixed costs − savings − instalments due − variable spent, each tappable); tap a PaceRuler → Insights category; tap next commitment → commitment detail; QuickActions open sheets (5.12–5.14).

**Coming up** (Clarity C6): after DayBars and before Budgets (payday: right after the hero; negative: after the figures). The next three items of the Agenda, so the two can never differ: overdue, undated, done and cancelled items are left out, and so is a timed item whose time has passed today. A payment opens its own page, an appointment or to-do its sheet, `All` the Agenda. Not in the first run and not without a payday. Demo (13 Sep): Odido 15 Sep € 27,00, Tandarts — controle 16 Sep 10:30, Rent 24 Sep € 1.150,00.

### 5.3 Transactions (Transacties)
Purpose: browse and correct.
Layout: search field (pill, merchant/description) · filter chips row (pills: Deze periode ▾, Rekening ▾ [only when > 1 account], Categorie ▾, Te controleren, In afwachting) · **PeriodBar** (DayBars head and chart, then the StackBar with the three biggest categories) · the list is the unified timeline: bank transactions plus pending purchases from e‑mail/manual (shown at their purchase date) · list grouped by date with day headers (`meta`, "gisteren", "12 sep") · day subtotal right‑aligned in `meta` · each day group on its own Card. Infinite scroll.
States: empty (EmptyState "Nog geen transacties" + `Importeer CAMT`) · filtered‑empty ("Niets gevonden voor 'coffee'") · needs‑review filter shows count in the chip.
Interactions: tap → 5.4. Long‑press → quick category change sheet.

### 5.4 Transaction detail
Layout: MoneyText(l) + merchant display name · date, how it was paid (Oct 2026: "Betaalpas", "Google Pay", "Tikkie", "Incasso", "Overboeking"… — read from the bank line, never part of the name), account · if matched from an e‑mail purchase: a block "Bestelling bol.com, order 12345, betaald via iDEAL (Mollie)" with the item list (`ReceiptItemRow`s) and "Bekijk e‑mail" (opens the mail app to that message via its web link when available) · category row (chip + "Wijzig") · "Onderdeel van vaste last: Huur" if matched (toggle to unlink) · linked receipt block (merchant, N items, total; tap → 5.8) or `Koppel bon` (opens list of unlinked receipts ±3 days) · raw bank description in `meta` in a `sheet` block (copyable) · footer: "Markeer als vaste last" / "Markeer als inkomen" (creates a candidate prefilled).
Category change → CategoryPicker; after choosing, toast "Categorie opgeslagen, ook toegepast op 14 eerdere transacties" with `Ongedaan maken`.

### 5.5 Scan — camera
Full‑screen camera, receipt guide rectangle (3:5, `sheet` 60% border), hint "Leg de bon plat, alles in beeld". Buttons: shutter (centre), gallery (left), flash (right), close (top‑left). Multiple pages: after a shot, "Nog een foto (lange bon)" adds a second image.

### 5.6 Scan — processing
Image thumbnail, progress text in steps: "Bon lezen…" → "Artikelen indelen…" → "Koppelen aan transactie…". Cancel available. On failure: "Kon de bon niet lezen. Probeer een scherpere foto." + `Opnieuw` / `Handmatig invoeren` (opens 5.7 with an empty item list).

### 5.7 Scan — receipt review
```
│ Lidl, Veghel                     ma 12 sep  │
│ € 34,18                          totaal     │
│ Gekoppeld aan: Lidl € 34,18 gisteren  ✓     │  ← or "Nog geen transactie gevonden"
│                                              │
│ Halfvolle melk 2L        staple     € 2,29  │
│ Chips paprika            snack      € 1,49  │
│ Bonus korting                     − € 0,50  │
│ …                                            │
│ + Artikel toevoegen                          │
│ Som artikelen € 34,18 ✓                      │  ← or "Som € 33,68 ≠ totaal € 34,18" in tight
│ [ Bevestigen ]                               │
```
Tap an item → inline edit (name, price, kind chip picker). Tap total → edit. If the sum mismatch persists, Bevestigen still allowed; receipt saved with "te controleren" chip.

### 5.8 Receipt detail
Same as review, read‑only, with "Bewerken", linked transaction row, and "Verwijder bon".

### 5.9 Plan — hub
Layout: To confirm block at top (ConfirmCards, max 3 visible + "Alle 14 bekijken") · then ListRows with value on the right:
- Inkomen — `€ 3.300 op de 24e`
- Vaste lasten — `€ 1.830 per maand, 14 posten`
- Potjes & kalender — `€ 165 per maand opzij`
- Spaardoelen — `Buffer 32 %`
- Budgetten — `€ 1.120 per periode`
- Wensenlijst — `€ 340 geparkeerd`
- Openstaand — `€ 412, Klarna` (hidden when none)
- Contracten — `Energie loopt af 1 mrt`
States: everything empty → each row shows "Nog niets" and the To confirm block explains "Na het importeren vind ik hier je vaste lasten."

**Rows since Clarity C6**, in this order: Left to spend (`€ 309,30`, opens Sheet/Explain) · Due (`€ 27 this period`) · Income · Fixed costs · Outstanding · Budgets · Savings (`Buffer 32 %`, holds Health too) · Shared · Wishes. "Yearly fixed costs" and "Health" are no longer rows: they are a filter of Fixed costs and a section of Savings. Without a payday, or while Today is in its first run, Left to spend shows "—" and opens nothing. Empty: Income, Fixed costs, Savings, Budgets (§5.36).

### 5.9a Plan — Due (`plan-due`, `plan-due-short`, `plan-due-empty`; Clarity C6)
Every payment of the next 60 days in day order: fixed costs, instalments and notice deadlines, the same ones on the same days as the Agenda (reminders without money stay in the Agenda). On top a card "Due this period" (what is still to pay before the next payday) with Left to spend under it; it opens `sh-explain-due`. Then one DueRow per payment.
- **Left after** = the balance now + the income expected by that day − the payments so far, this one included − the savings Kompas asks to move by that day − an amount for each day until then. The days run from today up to the day before the payment. Those up to and including the end of this period take this period's amount per day; later days take that of their own period: its income less its fixed costs, instalments, what it sets aside and its savings, never below 0, ÷ its days, rounded to the cent. The savings are what is still to be moved in this period, and the whole amount again on each payday; a transfer that is booked is off the balance and does not come off twice; one to an account that counts in the budget is still in the balance, so it still comes off (C-68). What a saving plan (§5.12) has put aside and is still on the accounts comes off as well, from today on, and its part of every later period on that payday (Clarity C7). A thing marked bought comes off until its debit is in. An income that came up to ten days early is in the balance: its payday adds nothing. One that the bank has not booked on its day counts for five days more. Without a known balance the line is left out. The sheet behind the card says in one line what comes off besides the payments: "Left after also takes off € 28,12 per day, and € 250,00 for savings on 24 Sep." With a saving plan a second line follows: `€ 668,00 is put aside for Rome, so it comes off.`, or before its first payday `You are putting € 334,00 a period aside for Rome.`
- **Certain**: a contract, an instalment, or a cost the owner entered or edited. **Likely**: read from earlier payments, or a yearly cost that is an estimate, also after an edit.
- A cost past its end date is not predicted.
- Nothing in 60 days: EmptyState "Nothing due soon" with `To fixed costs`.
- Demo (balance € 2.052,55; € 28,12 a day to 23 Sep, from the 24th on € 29,00: 3.300 − 1.706 monthly costs − 165 set aside − 250 savings − 309 Klarna = € 870 ÷ 30; on the 24th € 3.300 comes in and € 250 goes to savings, that of this period has been moved): Odido 15 Sep 27,00 → 1.969,31 · Rent 24 Sep 1.150,00 → 3.616,23 · Health insurance 28 Sep 142,00 → 3.358,23 · Klarna 28 Sep 206,00 → 3.152,23 · Energy 1 Oct 145,00 → 2.920,23 · Gym 1 Oct 29,00 (likely) → 2.891,23 · Car insurance 3 Oct 68,00 → 2.765,23 · Klarna 5 Oct 103,00 → 2.604,23 · Netflix 6 Oct 12,00 → 2.563,23. The short frame is the negative Today: € 940 on the accounts, nothing per day, the income not in; Odido leaves 913,00 and every later row says "Not enough".

### 5.10 Plan — To confirm (queue)
Full list of ConfirmCards, newest first. Header count "14 te bevestigen". Filter chips: Vaste lasten / Inkomen. Bulk action "Bevestig alles met hoge zekerheid" (candidates with amount CV < 5%). Empty: "Alles bevestigd. Nieuwe posten verschijnen hier vanzelf."
Candidate edit sheet: label, amount, cadence (maandelijks / per kwartaal / jaarlijks), due day, category, "Dit is mijn hoofdinkomen" toggle for credits, evidence list (last 5 occurrences). The category's `Wijzig` opens the category sheet in pick mode (Sheet/CategoryPicker-Pick) with the fixed-cost categories under "Vaste lasten" and no "—"; picking, or dismissing, returns to the candidate with its edits kept (27 Sep 2026, §12 item 17).

### 5.11 Plan — sections
- **Inkomen**: rows per source (label, amount, day). Primary marked "salarisdag". Yearly extras (Vakantiegeld mei, 13e maand dec) shown with month. Edit sheet as above; with Frequentie `Jaarlijks` it shows a **Maand** field of twelve pill chips (jan … dec) under Frequentie, hidden for the other frequencies (§12 item 17).
- **Vaste lasten**: rows grouped by category; each: label, amount, cadence + due day, status this cycle (`betaald 3 sep` / `verwacht 24 sep` / `2 periodes niet gezien` in `tight`). Detail: history sparkline of amounts, linked contract, "Niet meer actief".
- **Spaardoelen**: Buffer first (progress bar in `ink`, target, monthly contribution, "op koers / achter"); other goals marked "na buffer". Goal edit: label, target, monthly, deadline, linked savings account or manual balance. A one‑time hint block: "Zet een periodieke overboeking in de ABN AMRO app op de 25e: € 250 naar je spaarrekening. Kompas controleert of het gelukt is."
- **Budgetten**: table rows per variable category — three figures right‑aligned: `Nibud € 420` (`meta`), `Jouw mediaan € 540`, `Limiet € 480` (editable); PaceRuler beneath each for the current cycle. Header actions: `Voorstel maken` (→ 5.16) · `Wat als…` (→ 5.17). Under the header meta a link line `Nibud: alleen, € 2.000–2.750` opens **Sheet/NibudProfile** (title "Nibud-profiel", meta "Bepaalt de Nibud-kolom bij Budgetten.", Segmented `Soort huishouden` Alleen / Samen / Gezin, pill chips `Netto inkomen per maand` tot € 2.000 / € 2.000–2.750 / € 2.750–3.500 / meer dan € 3.500, the source line, `Opslaan`; decision #7). Tapping a row opens **Sheet/BudgetEdit**: the category as title, meta `Nibud € 420 · jouw mediaan € 540` (`—` where Nibud has no amount), AmountInput `Limiet per periode`, `Opslaan` (§12 item 17).
- **Wishes** (`plan-wishlist`, `-saving`, `-empty`, `-shared`; Clarity C7): rows: name, price, and what "Can I afford it?" says today: `Fits now` (`fine`), `Fits on 24 Sep` (`tight`), `Your income for this period is not in yet.` (`ink-2`), `Saving € 400 a period, ready on 24 Jan`, or `Not in sight yet` (`ink-2`); no second line when there is no answer (§5.12, "No answer"). Each wish is judged by itself; the line above the list has their total. Under the list the button `Can I afford it?`, which is also the button of the empty state. A row opens Sheet/WishDecide (`sh-decide`): the same answer for today, then `Bought` / `Let it go` / `7 more days`. The wish of a saving plan (`sh-decide-saving`) has `You are putting € 400 a period aside for this.` and `Stop saving` in the place of `7 more days`: the plan ends from this period on, the wish stays, and it is reminded of on the day it fits then (toast `Saving stopped`). Once something was put aside, a line under the card says where that stays: `If you stop or let it go, what you put aside stays on your account. It does not come back into Left to spend.` `Bought` has `Undo` in its toast: the wish comes back as it was, its saving plan and ready day too. Without an answer the sheet says what is needed first (§5.12, "No answer"), and the buttons stay. On Savings the row of a plan opens Wishes.
- **Te bevestigen** also lists proposed e‑mail senders (ConfirmCard variant: sender, example subject, `Toevoegen` / `Negeren`).
- **Openstaand**: rows per provider (Klarna, Riverty, ICS…): balance, next instalment + date, and a small line showing which data paths are active ("bank ✓ · e‑mail –" rendered as two chips, not a middle‑dot string). Tap → provider detail: purchases list (merchant, amount, plan, remaining), payments list, `Koppel e‑mail` (→ Settings → Bonnen → Mail), `Saldo corrigeren`. Add: `Klarna‑aankoop toevoegen` (merchant, amount, plan type: 30 dagen / 3 termijnen / financiering, first due date). A provider that appears in the bank's PSD2 list shows `Koppel via bank` instead.
- **Contracten**: rows: kind, provider, monthly amount, "loopt af 1 mrt, opzegtermijn 30 dagen". Edit: dates, notice days. Zorgverzekering row shows "overstappen 12 nov – 31 dec".

**Savings** (`plan-savings`, `-shared`, `-nopayday`, `-empty`; Clarity C6) replaces Spaardoelen and the Health page: the Buffer, the standing-order block, the goals after the buffer, then the section **Health** with the four blocks of §5.21 and `How is this calculated?` (`sh-explain-health`). Without a payday, or before the first import, the section keeps its title and shows the sentence and button of §5.21 in a small EmptyState, without the link: there are no figures to explain.
**Potjes & kalender** is gone (Clarity C6): a yearly or quarterly cost is a fixed cost with a due month and an amount set aside per month (§5.38a, §5.39), a yearly income is on Income, and a reminder without money is in the Agenda. The old addresses still work: `/plan/goals` and `/plan/health` open Savings, `/plan/provisions` opens Fixed costs on Yearly and quarterly.

### 5.12 Can I afford it? (`sh-afford` and its states; Clarity C7)
Opened from Today, Plan, Wishes, the + button and a price shared from a shop. It replaces Sheet/Check. Three fields, top to bottom: **What is it?** (text, asked for only when something is saved), **How much?** (AmountInput), **When? (optional)** (typed in words, `This Saturday, in March`). With a household also the switch **Shared with my partner**, and under it the Segmented `50 / 50` · `By income` · `Your share`; the last one opens an AmountInput `Your share`. The answer stands in the `Verdict` card and follows every key; nothing is read or sent while typing.

**The card.** First the word in its budget-status colour, then in `ink` at most two sentences: the amount or the day, and ONE reason. The accounts being short is said before the pace, and the other reason stands in `ink-2` (C-41). How it was worked out stands under that in `ink-2`: the owner never has to add anything up. At most three names in a list, the largest first, then `+2`.

| Answer | Frame | Sentences in `ink` | In `ink-2` |
|---|---|---|---|
| **Yes, you can.** (`fine`) | `sh-afford` | Then € 17 per day until payday. | the sum; already taken off |
| … and a later period ends short | `sh-afford-later` | the same | + On 23 Oct you would be € 85 short on your accounts, with or without this. |
| … for a later day | `sh-afford-day` | Then € 26 per day in that period. · Counted from 24 Oct, when that period starts. | the sum of that period; bills whose amount or day nobody knows |
| … balance not known | `sh-afford-nobalance` | + Kompas does not know your balance, so it cannot see whether the money is there. | the sum; already taken off |
| … shared | `sh-afford-shared`, `-shared-even`, `-shared-own` | + You pay € 240,00 at the till, and € 120,00 of it is your share. | (Not every income is known, so the price is split equally.) · the sum, with your share as "this" |
| **Not yet.** (`tight`), too tight | `sh-afford-notyet` | It fits on 24 Sep. · If you buy it now, € 5 per day is left until payday, less than half of your usual € 31. | the sum; already taken off |
| … below zero | – | It fits on 24 Sep. | the sum, which ends below zero, is the reason |
| … the accounts are short | `sh-afford-bill` | It fits on 24 Sep. · From 20 Sep you would be short on your accounts, by € 84 on 23 Sep. | Left to spend has room for this, but the money is not on your accounts. · why Due does not show it (below); no sum, for it says yes |
| … a saving plan is the reason | `sh-afford-plan` | It fits on 24 Oct. · You are putting € 400 a period aside for Weekend in Rome. | the tight sentence · Counted from … · the sum |
| … both | `sh-afford-both` | It fits on 24 Sep. · the short sentence | the tight sentence · the sum; already taken off |
| … spending counted since the statement | `sh-afford-since` | as the answer | Your statement of bunq ends on 8 Sep: € 122,84 is counted as spent since. (a connected bank: ABN AMRO was last updated on 8 Sep: …) |
| … the income is not in | `sh-afford-income` | Your income for this period is not in yet. | – |
| **No, not now.** (`over`), with a plan | `sh-afford-no` | Save € 400 a period from 24 Sep and you have it on 24 Jan. | (The last time € 330 is enough.) · the sum |
| … without a plan | `sh-afford-noplan` | Kompas found no saving plan that fits. (· the short sentence, when the accounts are short too) | the sum. Never "it cannot be saved for" |
| … the accounts are short | `sh-afford-short` | the short sentence | Left to spend has room for this, … |

- **The sum** is one line: `Left to spend € 309,30 − this € 120,00 = € 189,30 for 11 days`, or `… = € 1.690,70 below zero`. It always shows cents. When Left to spend is below zero already: `Left to spend is already € 84,10 below zero.` Amounts per day are rounded down to whole euros, as Today's; the usual one, a shortage and the last amount of a plan are rounded up.
- **Already taken off, still to pay before payday: € 27,00 (Odido)**: only for this period, and only when there is something.
- **Short on the accounts**: `From 20 Sep …, by € 84 on 23 Sep.` names the first day and the lowest one. When they are one day: `On 23 Sep you would be € 84 short on your accounts.`; when only the last evening is short: `If you spend all that is left, you are € 40 short on your accounts on 23 Sep.` A day that is today is `today`: `From today you would be short …`, `Today you would be € 84 short …`, `… short on your accounts today.`
- **The pace**: `If you buy it now, …` for today, `If you buy this, …` for a later day, `… is left in that period, …` for a later period. On the last day `Then € 5 for today.`; when less than a euro a day is left `Then nothing is left until payday.` and `If you buy it now, nothing is left until payday.`
- **Short beside a saving plan**, offered or its own: `If you buy it now, you are € 600 short on your accounts on 28 Dec.` (a later day: `If you buy this, …`; today: `… today.`), or it would read as the day on which the plan is ready.
- **A plan of one period**: `Put € 800 aside on 24 Oct and you have it.`
- **What Due does not show** is said in `ink-2`, one line for each: a shared bill you pay (`Water: € 240,00 leaves your account on 20 Sep. € 120,00 of it is not yours, and counts once you have it back.`; of a bill that is late: the day it was due), what you owe your partner by the balance of the Shared page (`You still owe Sara € 200,00, so it still comes off.`), what the bank shows after the day of a balance (`€ 250,00 was paid after the day of your balance, so it comes off.`), a cost typed by hand whose day has just passed (`Rent of 24 Oct is not seen on your bank yet, so it still comes off.`).
- **A saving plan of something else** (C-50): when the thing would fit without it, the plan is the reason and takes its place in `ink`; several plans: the one that takes the most of that period. When the accounts are short, what plans have put aside is one of the lines below: `€ 668,00 is put aside for Rome, so it comes off.` The same for the savings that Kompas still asks to move, the Buffer and the other goals (C-60): `€ 250,00 has yet to go to savings, so it comes off.`
- **A thing with a saving plan**: `€ 1.670,00 is put aside for this already.` in `ink-2`, and the sum has what is still missing as "this". A later period that ends short is then said without `with or without this`: the money that was put aside is gone too.
- **The balance** in `ink-2`: `Your balance is from 9 Sep.` when it is older than yesterday, `The balance of bunq is not known, so it is not counted.` for an account without one, `The day of your balance is not known.` when only its day is missing.
- **Buffer**, on a No that would break into it: `It would take your Buffer below one month of fixed costs.`

**Buttons.** `Save as wish` stands on every answer (C-64), `Close` beside the first button. Yes for today: `I bought it` (primary: it counts as bought at once, toast `Taken off Left to spend` with `Undo`), and `Save as wish` as a text button under the row. No with a plan: `Save as a savings goal`, and the same text button. Every other answer: `Save as wish` is the first button; when the answer is not a yes, `Save it as a wish and we remind you when it fits.` stands under the card. Without an answer there is no `Save as wish`. A thing with a saving plan that runs (found by its name and price, C-72) is a wish already: there it is left out, and `I bought it` buys that wish. Without a name: `Enter a name.` under the field and in a toast, for the field can be out of sight. A wish saved from a yes comes up after its cooling-off, and not before the day that was asked about; one that fits on no known day as soon as it does.

**The day.** The day that was read stands under the field with its weekday, and with its year when that is not this year: `Sun 1 Nov`. Not understood (`sh-afford-baddate`): `We could not read that date. Try 12 Dec or next Saturday.` under the field and no card. Further than a year: `Choose a date within a year.` A day that has passed: `That day has passed, so this is for today.` and the answer for today.

**No answer.** A yes or a no would be a guess: one instruction, the button that solves it, no fields and no status colour.
- `sh-afford-statement`: `Bring in the statement of bunq first.` / `Kompas sees this account up to 4 Sep, not what you paid after that.` / `Import bank statement`. For a balance of more than a week ago, or one that ends before a payday that has passed while the income has not been seen yet (not on payday itself: nobody has a newer one); it names the account, the oldest when there are more.
- `sh-afford-update`: `Update ABN AMRO first.`, the same second line, `Update now` (reads the bank and answers; when the bank cannot be reached, the toast `Kompas could not work this out. Try again.`). For a connected bank that was not read for more than a week.
- `sh-afford-reconnect`: `Connect ABN AMRO again first.`, the same second line, `Reconnect`. Only for a bank whose consent has ended.
- No frame of its own: the figures could not be read. `Kompas could not work this out. Try again.` / `Try again`. While they are being read there is no answer and no button that acts on one.
- `sh-afford-nopayday`: `Add your income and payday first. Then Kompas can answer this.` / `Add your income`.

The rule itself (both halves, the budget and the money on the accounts) is in `src/engine/afford.ts`. The Assistant answers with the same function. A thing paid later is judged at its full price now, never by its first instalment.

**The category of a fixed cost** (`sh-category-pick`, from "Change" on Sheet/Candidate; 27 Sep 2026): the category sheet in pick mode with the fixed-cost categories, the current one checked. There is no "Also apply to … earlier transactions" switch. Picking a row, or dismissing, returns to the candidate. Its other use, the category of Sheet/Check, went with that sheet.

### 5.13 Wish sheet
Gone since Clarity C7: a wish is saved from "Can I afford it?" (§5.12).

### 5.14 Cash sheet — amount, category chips (most‑used first), note. Toast "Contant genoteerd".

### 5.15 Weekly review (full screen, Sunday)
Sections in order, each one glance: **Deze week** (variable spend vs weekly share, top 3 merchants) · **Komende 7 dagen** (commitments with dates, projected balance after them) · **Op te ruimen** (rows: "4 transacties zonder categorie", "1 bon te controleren", "2 vaste lasten te bevestigen", "1 wens te beslissen" — each a link) · **Iets bijzonders deze week?** (one text field, optional) · `Klaar`. If nothing to clean up, the section reads "Niets op te ruimen."

### 5.16 Plan — Proposal
Explanation paragraph (LLM prose from the plan generator) · table: category, huidig, voorstel, verschil; discretionary cuts highlighted in `tight` text; grocery line shows "waarvan snacks/drank € 71" · per‑row edit · `Toepassen` / `Niet nu`. Never applies automatically.

**Real data (Phase 8).** The rows come from the plan generator (phone spec §11.7): baselines are the six-cycle medians, cuts come from the discretionary categories first, then groceries' snack share. The paragraph is the model's wording of the generator's explanation, checked so it quotes only amounts from the proposal; without a model (or when the check fails) it is the app's own two or three sentences — "Je medianen liggen € 46 boven wat er na vaste lasten, potjes en sparen overblijft. Dit voorstel verlaagt 5 categorieën met samen € 49." and, when a gap remains, "Er blijft € 32 tekort; kijk ook naar je vaste lasten.". `Toepassen` writes the proposed limits; nothing applies on its own.

### 5.17 Plan — What‑if
Sliders per discretionary category (current → proposed), toggles per commitment ("zonder sportschool"), goal contribution slider; live result block at the top: safe‑to‑spend per period and per day, savings per month. `Maak dit mijn plan` writes budgets.

### 5.17a Insights — Online aankopen
Share of variable spend that came from online orders (from e‑mail), top webshops this cycle, refunds received, and pending purchases not yet seen on the bank ("€ 61 in afwachting").

### 5.18 Money (`money`; was the Insights overview)
In this order: **PeriodPicker** and its note · **ScopeChips** (only in a household) · the **figures** card with three FigureRows: In; Out with Fixed and Variable; Kept with Saved beside it · the segmented list **By category / By shop / By product** · one card with What changed, Transactions, Receipts, and Accounts and balance (opens Sheet/Accounts).
- By category sums to Out to the cent and shows each category's share of what was spent. A category with more refunds than spend (Refund is one) has its amount with a minus and no share. A row opens its category.
- A pay-later order is in Out when its instalments leave the account, under Buy-now-pay-later. By shop has the order in full at its shop, on its order day, and leaves the provider out.
- By shop shows what was bought at each shop, and By product what is on the receipts, in every category. Neither has to match Out and neither follows Mine / Shared, so each has one quiet line under it: "What you bought at each shop, shared or not. It can differ from Out." / "What is on your receipts, shared or not. It can differ from Out." A row opens the shop or the product's prices; an "Other" row opens its category.
- A list with no row in the period says "Nothing in this period".
- Breakdown, Trend, Planned vs actual, Groceries and Receipts from e-mail left this page (owner, 24 Dec 2026).
- Demo: In 3.300,00 (+ 120); Out 2.472,70 (+ 40) = Fixed 1.830,00 + Variable 642,70; Kept 827,30 (+ 80); Saved 250,00. Categories: Housing 1.436,67 · Groceries 312,00 (+ 4) · Insurance 253,34 · Subscriptions 139,99 (− 20) · Clothing 96,00 (+ 60) · Eating out 96,00 (+ 41) · Delivery 44,00 (− 9) · Transport 41,00 (− 38) · Coffee & snacks 31,00 (+ 2) · Other 22,70.

### 5.18a Money — What changed (`money-changed`, `money-changed-empty`)
PeriodPicker, then three sections. **Leaks**: LeakRows, biggest first, and under them the rule with the engine's own numbers ("Small, frequent spending at one shop (6+ visits, usually € 15 or less), or 3+ visits for Coffee & snacks, Delivery or Eating out. Snacks, drinks, alcohol and ready meals come from your receipts."; both visit counts and the amount are the engine's, the category names the app's). A reason is "Small and frequent visits" or "A habit that comes back often". A shop opens its page, the receipt kinds open Receipts. **Rising**: Shops, then Products, at most five each, biggest rise first. **Compare**: this period against the last by category, only the categories that went up or down, biggest change first. Under it **Where did the money go?**, the Narration card, shown only for the current period and only when the assistant wrote one; it compares the same days as the rows. No other comparison is offered: "same period last year" and "median of 6" are gone (owner, 24 Dec 2026). A section with no row is hidden with its header (so is Shops or Products under Rising). With no leak, no riser and no moved category: "Nothing changed this period" and `To transactions`.

The alert "Period closed" opens this page on the period that closed, the leak alert on the current one; a period chosen after that stands.

### 5.18b Money — Receipts (`money-receipts`, `money-receipts-empty`)
PeriodPicker, search, two chip rows (All sources · Email · Shop · Scan · Added by hand; All · Linked · Not linked yet) and the period's receipts as ReceiptRows, newest first, refunded ones too. A row opens the receipt. A search or filter without a match: "No receipts found" and `Clear filters`. No receipt in the period: "No receipts in this period" and `Scan a receipt`.

### 5.18c Money — Product prices (`money-product`, `money-product-empty`; demo: Milk)
The product and its category chip, over this period and the twelve before it whatever period the other pages show. **Price per shop**: per shop its latest price in the unit that shop sells it by ("per kg", "per litre", "per piece") and "Price on 10 Sep"; the chip "Cheapest now" only among the shops that sell it by the product's main unit. A row opens the shop. **Price over time**: per shop the first price with its month, a sparkline and the latest price. **Bought**: "4× per period". A shop whose price has no unit shows no unit word. With no price at any shop, one quiet line takes the place of both price cards: "No prices yet. They appear when a receipt lists this product."

### 5.19 Insights — Category explorer (three levels)
Purpose: "where did the money go, and what's the pattern" — one screen pattern reused at every level.
```
│ ‹ Boodschappen                 24 aug – 23 sep │
│ € 540,20     vorige € 480,10   mediaan € 512   │
│ ▁▂▃▂▃▄▃▅▄▆▅▆   stijgend                        │  ← 12-cycle sparkline + trend word
│ 78 % met bon                                    │  ← receipt coverage
│                                                  │
│ Vergelijk met:  [vorige periode ▾]               │
│                                                  │
│ Zuivel & eieren   € 84,30   +€ 9,10   ▁▃▂▄▃▅  › │  ← ranked rows, biggest first
│ Fruit             € 62,10   +€ 4,00   ▂▂▃▃▄▄  › │
│ Snacks & zoet     € 58,40   +€ 21,00  ▁▁▂▂▄▆  › │     (discretionary rows marked with a small
│ Groente           € 55,00   −€ 2,10   ▃▃▃▃▃▃  › │      "keuze" chip, no colour)
│ …                                                │
│ Zonder bon        € 118,00  −€ 6,00           › │  ← remainder, tap → transactions without receipt
│                                                  │
│ Grootste veranderingen                           │
│ ▲ Snacks & zoet  +€ 21   ▲ Kant-en-klaar +€ 12   │
│ ▼ Alcohol −€ 15                                  │
```
Tap a row → the same screen one level down (Fruit → products: "Banaan € 14,20, 6× · +€ 3,10 · stijgend", "Aardbeien € 9,80, 2×", …). Product level adds: unit price when known ("€ 1,42 per kg, was € 1,29"), store split ("Lidl € 9,10" and "AH € 5,10" as two chips), buys per period, typical weekday. Long‑press a product → "Corrigeer product/subcategorie" (updates the alias).
Header action "Uitleg" → narration sheet: ≤ 8 sentences from the analytics ("Boodschappen € 540, € 60 meer dan vorige periode. Het verschil zit vooral in snacks en zoet (+€ 21) en kant‑en‑klaar (+€ 12). Bananen zijn je meest gekochte product: 6 keer, € 14,20."). No advice.
The same explorer serves Eating out (Restaurant / Café / Fast food / Delivery → merchants) and Transport (Fuel / OV / Parking → merchants). Categories without subcategories go straight to merchants.

### 5.19a Insights — Category chart
12‑cycle bar chart on a Card: past cycles in `brand` at 24 %, the current cycle in the category colour; the median as a solid `brand` line with a `brand-soft` label ("mediaan € 540"), the Nibud reference as a dashed `ink-3` line with a neutral `sheet` label ("Nibud € 420") — reference lines never use status colours. Month labels under the axis, the caption sentence under them. Shop rows carry a category avatar, a share bar and the share ("5 bezoeken · 54 %"). Reached from the explorer header ("Grafiek").
**When the budget differs from Money** (`insights-category-differs`, Clarity C6): a category whose budget spend is not its Money row shows one quiet line under the period: "This budget counts cash, and what you still owe in full on the day you bought it. Money shows what left your account." Only when cash, or an order still owed, is the reason; no line when the two are equal, or differ for another reason (a refund filed elsewhere, a split).

### 5.21 Insights — Health
Since Clarity C6 this is a section of Savings (§5.11), no page of its own. The last point is the open period, and `sh-explain-health` lists the amounts behind it. The Buffer is counted in months of usual costs: the fixed costs of this period plus the usual variable spending (the median of the last six closed periods); the sheet names both under the Buffer ("0,4 months of usual costs", "Fixed costs · € 1.830,00", "Usual variable spending · € 570,00").
Four blocks, each: figure, one‑line meaning ("Spaarquote 6 % — deel van je inkomen dat naar sparen ging"), 12‑cycle sparkline, arrow. No composite score, no colour.
Useful from day one (Oct 2026, owner: the page was always empty): once a payday is set the app backfills every full cycle of the imported history (after a statement import, a bank sync or setting the payday), so the sparklines show the history at once, and the open cycle is the last point even before any cycle has closed. There is no savings balance for a past cycle, so the Buffer card shows only the points that are real (backfilled periods have none; the open one uses today's balance). Empty states are one sentence and one button, under Health on Savings (`Screen/PlanSavings-NoPayday`, `-Empty`): no payday → "Set your payday to see your financial health" + `Set your payday` (opens the payday sheet); a payday and no booking yet → "Your health appears after your first bank import or sync." + `Add a source` (opens Sources).

### 5.22 Inbox
**Alerts | E-mail** (Oct 2026, owner: mail content belongs here, not in Settings): two filter chips under the title. E-mail shows the senders Kompas reads — chips `Active · n` (the first five, "… n more"), `Proposed · n` (opens Plan → To confirm → E-mail) and `Blocked · n` (its own list); "Nothing yet" for an empty list. Settings → E-mail's Senders row opens it (`/inbox?tab=mail`).
List of AlertRows, unread first, grouped "Vandaag / Eerder". Swipe to mark read. Empty: "Niets nieuws." Long‑press → "Dempen 24 uur" (mute).
Leak alert (`leak_summary`, phone spec §12.2, owner request 27 Sep 2026): from mid‑cycle, when the top leak (§11.10) is over € 75, once per cycle — title `<leak>: € 81 deze periode`, body `9 keer, mediaan € 9. Grootste lek.`; tap → What changed, on the current period.
Pay‑later question (`paylater_question`, Task 8b, 27 Sep 2026): a pay‑later guess in the check band (0.50–0.80) asks once per merchant — title `Is <payee> een dienst voor achteraf betalen?` (the payee as the bank wrote it, never translated), body `Dan komen de betalingen onder Openstaand.`, and ConfirmCard's small actions under the text (`Ja` primary, `Nee` text). The row itself is not a button; an answer files it under Eerder without its buttons. Ja → the merchant goes to Openstaand and its liability asks for the balance; Nee → the category stays and the merchant is never asked again. Real data only (hidden in the demo frame).
Invoice question (`invoice_match_question`, Jev everywhere H2, 28 Sep 2026): an invoice mail the classifier ties to a fixed cost in the ask band (0.50–0.80), more than 2 % off its amount, asks once per invoice before any amount changes — title `Hoort deze factuur van € 97 bij <vaste last>?` (EN `Does this invoice of € 97 belong to <fixed cost>?`), body `Uit een mail van <afzender>.`, the same row with `Ja` / `Nee` as the pay‑later question. Ja → the fixed cost takes the amount (and `commitment_amount_changed` says so); Nee → that sender and fixed cost are never asked again. Real data only (hidden in the demo frame).
Classifier questions (Jev everywhere M3–M5, 28 Sep 2026), the same row, each once, real data only (hidden in the demo frame); shop, payee and wish names as written, never translated:
- `payment_method_question` — an order mail's payment method in doubt about a debt: `Hoe heb je betaald bij <winkel> (€ 89,95)?` (EN `How did you pay at <shop> (€ 89,95)?`), body `Achteraf betalen zet het onder Openstaand.`, actions `Direct betaald` (primary) / `Achteraf betalen` (text). Achteraf betalen → the provider's debt as a mail that said so would make; Direct betaald → no debt, the purchase waits for its bank row.
- `refund_match_question` — a refund without an order number: `Hoort deze terugbetaling van € 30 bij <winkel> van 3 sep?`, body `Dan wordt het verrekend met die aankoop.`, `Ja` / `Nee`. Ja → settled against that purchase; Nee → that purchase is not offered for this refund again.
- `wish_match_question` — a payment that may be a parked wish: `Is deze betaling aan <begunstigde> je <wens>?`, body `Dan staat de wens op gekocht.`, `Ja` / `Nee`. Ja → the wish is bought with that payment; Nee → never asked again. Also asked, with or without a key, of a thing marked bought or a wish with a saving plan whose price fits a payment under another name (Clarity C7, C-63): of what was marked bought the body is `Dan telt het niet meer dubbel.`; one question at a time, and after Nee the next payment that fits.
Urgent Te doen items (`task_urgent`) are in the Inbox as soon as they are raised; their notification follows a minute later, and waits for the end of quiet hours.

### 5.23 Chat
Title "Chat" with the one-line promise under it ("Vragen over je eigen cijfers. Kompas kijkt alleen, verandert niets."). Thread of ChatBubbles: user in the brand gradient, assistant plain on `paper` led by the Kompas mark, with an answer-figure card when the answer has a number (the figure plus its chart: StackBar + legend for "waar ging mijn geld heen", MiniBars per shop for "snacks"), the prose, a provenance line ("opgezocht: periodeoverzicht" / "opgezocht: bonnen deze periode") and follow-up pills (at most two: "Stijgers en dalers", "Vergelijk met vorige periode"; "Per bon", "Bekijk boodschappen"). Suggested prompts are pills above the composer; on the empty screen an intro block (mark + promise) and the prompts as rows: "Waar ging mijn geld heen deze periode?", "Wat als ik de sportschool opzeg?", "Hoeveel gaf ik uit aan snacks?", "Waar gaat mijn boodschappengeld naartoe en wat verandert er?". Amounts in answers formatted with MoneyText style. Composer: pill input + round gradient send button; streaming text.

**Chat — live (Phase 8, `Screen/Chat-Live`).** With an AI provider set up, a question goes to the model, which looks the numbers up with read-only tools on the phone. An answer from the model is prose (`body`) and the provenance line, without a figure card (the figure card stays for answers the app composes itself). The provenance line names each tool once, joined: "opgezocht: periodeoverzicht, stijgers, patronen". While a question is in progress its row shows "Kompas zoekt het op…" in `ink-3` and the provenance so far; the composer and the suggestions stay usable. Tapping a suggestion sends it. If the provider is not set up or not reachable, a toast says so ("Stel eerst een aanbieder en API-sleutel in." / "Aanbieder niet bereikbaar.") and the question stays in the composer. Chat changes something only with the owner's OK: a wish, a cash note or marking an alert read opens `Dialog/chat-confirm` first — title "Op je wensenlijst zetten?" / "Contant noteren?" / "Melding als gelezen markeren?", the body names what would be saved ("Koptelefoon · € 249,00") followed by "Chat verandert alleen iets als jij het toestaat.", the safe choice first ("Annuleren", secondary, focused) and "Toestaan" (primary). Declining writes nothing and the answer says so. The thread is kept per day on the phone.

### 5.24 Settings hub
ListRows: Banken (`ABN AMRO, bunq` / `niet verbonden` / `1 verloopt over 3 dagen` in `tight`) · Bonnen (`Lidl, AH, e‑mail` — names of active sources) · AI (`DeepSeek`) · Importeren · Back‑up (**[phone‑only]**, `laatste: vandaag 14:02`) · Meldingen · Taal & thema · Diagnose · Over.

### 5.24a Settings — E‑mail
Purpose: connect a mailbox and control exactly which senders are read.
```
│ E‑mail                                        │
│ Gmail  m•••••@gmail.com   verbonden           │
│   laatste controle 14:02, 3 nieuwe aankopen   │
│   [ Verbinding verbreken ]                    │
│ + Mailbox toevoegen  (Gmail / Outlook)        │
│                                                │
│ Afzenders die ik lees (14)                     │
│ bol.com        noreply@bol.com        actief  │
│ Klarna         *@klarna.com           actief  │
│ Coolblue       …                      actief  │
│ + Afzender toevoegen                           │
│                                                │
│ Voorgesteld (2)                                │
│ Zalando  "Je bestelling is bevestigd" 10 sep   │
│                     [ Toevoegen ] [ Negeren ]  │
│                                                │
│ Kompas leest alleen e‑mails van de afzenders   │
│ hierboven, alleen‑lezen. Berichten worden niet │
│ bewaard; alleen de aankoopgegevens.            │
```
Connect flow: `Mailbox toevoegen` → pick Gmail / Outlook → system browser OAuth (read‑only scope named on screen) → back → account row appears → "Eerste controle: laatste 90 dagen…" progress → result "23 aankopen gevonden, 2 nieuwe afzenders voorgesteld".
Sender row tap → detail: pattern, kind hint (bestelling / bon / abonnement / BNPL), purchases found, `Blokkeren`. Proposed senders also appear in Plan → Te bevestigen. States: not connected (EmptyState "Koppel je mailbox om online aankopen automatisch te zien." + `Mailbox toevoegen`); token expired (`tight` line "Toegang verlopen" + `Opnieuw koppelen`).

### 5.25 Settings — Banken
List of connections, one block each: bank logo + name, status (`verbonden tot 12 mrt` / `verloopt over 3 dagen` in `tight` / `verlopen` in `over`), last sync, then its account rows: name, masked IBAN (`NL•• •••• 1234`), kind chip (betaal / spaar / krediet), toggle **Meetellen in budget**, and for savings accounts "Gekoppeld aan: Buffer". Block actions: `Vernieuw toestemming`, `Verbinding verbreken`. **[phone‑only]** per connection "Bankverzoeken vandaag: 2 van 4".
Footer: `Voeg bank toe` → **ASPSP picker sheet**: search field, ABN AMRO pinned at top, then the live list for NL (logo, name); tapping opens the system browser with the line "Je logt in bij <bank>. Kompas leest alleen rekeningen en transacties, tot 180 dagen." After the callback, the new connection block appears with all its accounts toggled on except credit accounts (off by default, with the note "Kredietrekeningen tellen als openstaand, niet als uitgaven").
Empty: "Nog geen bank gekoppeld. Je kunt ook eerst een CAMT‑bestand importeren." + `Voeg bank toe` + `Importeer bestand`.

### 5.26 Settings — Bonnen (receipt sources)
Rendered from the source registry, so new stores appear without UI changes. Sections: **Actief** and **Beschikbaar**. Each row: source name, one‑line note from the registry ("Bonnen uit de Lidl Plus‑app", "Alleen online bestellingen", "Bonnen uit je e‑mail"), status (`ingelogd, 12 bonnen deze periode` / `niet ingelogd` / `fout sinds 3 sep` in `tight`), last sync, action by auth kind: `Inloggen` (WebView with top bar "Log in bij <store>; daarna keer je vanzelf terug."), `Plak token` (paste sheet with instructions link), `Koppel e‑mail` (IMAP/Gmail sheet), or nothing for Foto (always on, shown first with "altijd beschikbaar").
**Mail source sheet**: mailbox address, method (Gmail / IMAP), app password field (masked), sender allow‑list as chips with defaults (Klarna, bol.com, Jumbo, Riverty) and `Voeg afzender toe`; note: "Kompas leest alleen e‑mails van deze afzenders en wijzigt niets in je mailbox."
Footer: `Winkel toevoegen?` opens a short sheet: "Nieuwe winkels worden als module toegevoegd. Tot die tijd: scan de bon." with a text field to note the store name (stored as a request in settings for the developer).

### 5.27 Settings — AI
**Readability pass (Oct 2026, owner: too much text, no separation):** the intro is one line ("Two AI helpers sort and explain your money. Neither sees account numbers."); each section's test is a brand-coloured row inside its card (`Test connection`, `Test the model`), with one short line under the card ("Sorts categories, receipt items and mail." / "Chat, explanations, reading receipts and mail." + "Without a TypeSafe key, this model does the sorting too." while there is no key); the mail switch's line is "Sender, subject and the first lines go to TypeSafe, cleaned up."; what each service receives is its own card "What is sent" (TypeSafe / Your AI model, a two-line row each), with one line under it (25 Dec 2026): "Your AI model sees a code instead of the names of people you pay. A name you type yourself, or one inside a description, an e-mail or a receipt, can still go along." (it said that the Assistant sends the names, until it sent codes) Where this differs from the text below, this wins.
Purpose (Task 4b, owner request 27 Sep): two choices only. **Snel sorteren (TypeSafe Jev)** answers every classification task (categories, receipt lines, mail); **Slimme assistent (jouw AI‑model)** does everything else. Per‑task and per‑provider choices stay in the backend (`ai.<task>` overrides, `ai.default`) without UI. The name in brackets is the classifier's own (config/classifier.json `displayName`, today "TypeSafe Jev"), put into the section title verbatim through the `Fast sorting (…)` rule (compose.ts `fastSorting`), so another classifier needs no new string (docs/classifier.md).
```
│ AI                                             │
│ Naar TypeSafe gaan winkel- en artikelnamen, en │
│ voor de controle op achteraf betalen opge‑     │
│ schoonde omschrijvingen en bedragen. Naar je   │
│ AI‑model gaan … Nooit rekeningnummers.         │
│ SNEL SORTEREN (TYPESAFE JEV)                   │
│ Sleutel              niet ingesteld  Plakken   │
│ Alle e‑mail controleren op afspraken…   [ o]   │
│ Gebruikt voor: categorieën, artikelen op bonnen│
│ en e‑mail sorteren.                            │
│ Test verbinding                                │
│ SLIMME ASSISTENT (JOUW AI‑MODEL)               │
│ Aanbieder en model  DeepSeek · deepseek-chat › │
│ Gebruikt voor: chat, uitleg, bonnen lezen en   │
│ e‑mails uitlezen.                              │
│ Zonder TypeSafe‑sleutel sorteert dit model ook.│
│ [ Test ]                                       │
```
The paragraph under the title says what leaves the phone for each choice: "Naar TypeSafe gaan winkel- en artikelnamen en opgeschoonde omschrijvingen en bedragen. Naar je AI-model gaan winkelnamen met opgeschoonde omschrijvingen en bedragen, artikelnamen, bonfoto's, de opgeschoonde tekst van e-mails die de e-mailcontrole als afspraak of actie aanmerkte en van gekozen afzenders, en voor chat en uitleg de cijfers die daarvoor nodig zijn. Nooit rekeningnummers." (the mail check's own sub-line covers the mail sent to TypeSafe).
**Snel sorteren** (mail triage spec §3.3): a row `Sleutel` with its value (`niet ingesteld`, or the masked key) and a text button `Plakken` (reads the clipboard; a pasted text that is not a key is not stored and shows the `over` line "Deze sleutel klopt niet") or `Vergeten` once a key is stored (forgetting it also turns the check off); the switch **"Alle e‑mail controleren op afspraken en acties"** with the sub‑line "Afzender, onderwerp en het begin van de tekst (opgeschoond: adressen, nummers en aanhef weggelaten) gaan naar TypeSafe.", off by default and dimmed/disabled (opacity .5) without a key — switching it on marks mail older than 14 days as checked, so the first pass reads only recent mail; an `over` line "Sleutel geweigerd" after TypeSafe refused the key (cleared by a new key); the meta line "Gebruikt voor: …"; and a text button `Test verbinding` (one tiny request) that toasts "Verbinding werkt", "Sleutel geweigerd" or "Geen verbinding" — or "Plak eerst een sleutel" without a key. The demo has no key.
**Slimme assistent**: the row `Aanbieder en model` shows "provider · model" (or "Nog niets") and opens Sheet/ProviderPicker (title "Slimme assistent"; writes `ai.default`); the meta line "Gebruikt voor: …", and "Zonder TypeSafe‑sleutel sorteert dit model ook." while Snel sorteren has no key; `Test` opens Sheet/AiTest. Real data only: when the model cannot read receipt photos, a two‑line row `Bonnen lezen` / "Dit model kan geen bonfoto's lezen." with the provider's recommended vision model and a text button `Gebruiken`, which stores it as `ai.receiptVision` and toasts "Bonnen lezen ingesteld" (no button when the provider has no such model).
The provider list is rendered from `providers.json`, so adding a preset is config, not UI.

### 5.28 Settings — Import
**Import** (`settings-import`, Oct 2026): title "Bankafschrift importeren", the meta line saying Kompas reads the transactions from a statement file and sorts them into shops, income and fixed costs, a brand Banner "Importeer minstens 3 maanden" (sub: with 3 months or more income and fixed costs are told from one-off spending; a full year also finds yearly costs), section "Je bank" and an AspspPicker with Bank connect's banks (ABN AMRO, ING, Rabobank, bunq, Revolut, Triodos, ASN Bank) plus "Andere bank". A bank opens **its download steps** (`settings-import-bank`, route `/settings/import/<bank>`): the bank's name as title, section "Zo download je het", **HowToSteps** (an ordered list, brand numbers) — the bank's steps from `src/integrations/import/banks.ts` (the prototype's `IMPORT_BANKS`) and the shared last step "Zet het bestand op deze telefoon, via e-mail of een cloudmap. Een ZIP mag ook." — an ink‑3 note that menu names differ per version, `Bestanden kiezen` (several files at once, any type: CAMT.053, MT940, the bank's CSV, a ZIP of them; the format is read from the content, never the bank choice) and the meta line that earlier imports are skipped. While reading: SyncStatus "Bestand 3 van 98 lezen…". **Summary** (`settings-import-done`, `?state=done`): "421 nieuw · 96 al geïmporteerd"; a tight Banner "Minder dan 3 maanden geïmporteerd" when the files span under 12 weeks; section "Rekeningen", a row per account (bank from the IBAN · •••• last four; "1 jun – 30 sep 2026 · 508 transacties"); "Ontvangen € … · uitgegeven € …"; section "Overgeslagen bestanden" with each skipped file and why ("Geen bankafschrift", "Kon niet worden gelezen", "Beschadigd of onvolledig bestand") — the other files still import; then "Categorieën toewijzen…" and the fine line "Categorieën toegewezen · 23 te controleren · 8 vaste lasten gevonden" with `Naar Vandaag`.

### 5.29 Settings — Backup **[phone‑only]**
Destination folder row (SAF picker) · passphrase set/change · "Bonnen meenemen" toggle · `Nu back‑uppen` · last 5 backups list · `Herstellen` (file picker → passphrase → confirm dialog "Dit vervangt alle gegevens op deze telefoon").
Passphrase sheet (Sheet/Passphrase, §12 #16): set mode — "Wachtwoordzin", "Herhaal wachtwoordzin", "Onthouden op deze telefoon" (on), `Opslaan`; a backup whose passphrase is not remembered opens the same set mode with the button `Nu back‑uppen`; restore mode — one field under "Voer de wachtwoordzin van deze back‑up in.", button `Herstellen`. Inline `over` lines: "Minimaal 8 tekens.", "De wachtwoordzinnen verschillen.", "Verkeerde wachtwoordzin.", "Dit bestand is geen Kompas‑back‑up.". Backups are named `kompas-backup-yyyyMMdd-HHmm.enc`; the newest 14 are kept.
**Keep history** (Oct 2026, owner request): a pick list in its own card under `Herstellen` (the Language list's rows: name, a line on what it keeps, the chosen one in brand with a tick) — `1 jaar` "Enough for budgets and monthly costs" / `2 jaar` "Also compares with the same month last year" / `Alles` "Nothing is removed" (default `Alles`) — with the meta line "Transactions, receipts and purchases older than this are removed from this phone. Yearly costs need 3 years of history to be found." Choosing a shorter window opens `dlg-history` ("Remove history older than 1 year?", body naming the cut-off day, `Cancel` focused, `Remove` danger); a longer one saves at once. On confirm the older transactions, receipts (with their photos) and purchases are deleted; fixed costs, income, rules, shops and contracts stay. An import skips rows older than the window, and each sync removes rows as they age out (src/services/history.ts).

### 5.29b Settings — Reset data (Oct 2026, owner request)
Hub row "Reset data" (trash tile) under Backup. The screen: title, meta "Start over with a clean slate. A backup keeps a copy; this phone does not.", a card with one two-line row per area — Transactions ("Imported and bank rows, with their categories"), Banks & accounts ("Connections, accounts and their transactions"), Shops ("Shop names, merges and what Kompas learned"; every row the owner did not file opens again for the classifier), Plan ("Fixed costs, income, budgets, goals, contracts and wishes"; the payday too), Receipts ("Receipts, their items and photos"), E-mail ("Mailboxes, senders, and orders and to-dos from mail") — and `Reset everything` (secondary, danger red). Each asks first in `dlg-reset` ("Reset shops?", "They are removed from this phone and can't be brought back, except from a backup.", `Cancel` focused, `Reset` danger); everything: "All data on this phone is removed and Kompas starts as new. Your AI keys, language and theme stay." and returns to Today's first run. Toast "Reset done". src/services/reset.ts.

### 5.30 Settings — Notifications
Quiet hours (22:00–07:00 default) · per‑kind toggles grouped: Dagelijks (dagbudget) / Vaste lasten / Salaris & sparen / Wensen & weekoverzicht / Contracten / Bank · `Demp 24 uur`.

### 5.31 Settings — Diagnostics
Sync runs list (job, time, inserted/skipped, status) · log viewer · `Exporteer logboek`.

### 5.32 Today — states (built as separate frames)
Banners on the sky keep 16px between the last banner and the hero (Oct 2026, owner: "Safe to spend" must not read as part of a banner).
- **Payday + Sunday** (`Screen/Today-Payday`): banner "Salaris ontvangen. Zet € 250 apart voor Buffer." with `Open ABN AMRO` / `Gedaan`; SyncStatus "bijwerken…"; hero at day 1 of 31; ReviewCard above budgets; rulers at zero.
- **Negative + stale** (`Screen/Today-Negative`): banner `over` "Salaris nog niet ontvangen (verwacht 24 sep)"; banner `tight` "Bank niet bereikbaar. Je gegevens zijn van 3 dagen geleden."; hero in the red gradient with "Je zit € 84 onder nul deze periode"; next commitment chip `over` "€ 210 tekort"; SyncStatus `tight`.
- **No payday** (`Screen/Today-NoPayday`): banner "Stel je salarisdag in"; hero "—" with the action link; figures show detected fixed costs.
- Balance row opens the **Accounts sheet** (5.41) when more than one account counts.

- **Bank consent** (`Screen/Today-ConsentSoon`, `Screen/Today-ConsentExpired`, Clarity C10): one Banner with `Reconnect`. Within 14 days of the end: `tight`, "ABN AMRO consent ends on 14 Oct (9 days)", or "ABN AMRO consent ends today" on the last day. Ended: `over`, "ABN AMRO is disconnected". The stale sync line is unchanged.

### 5.33 Transactions — additions (F31, F34, F33)
**Filters** (Oct 2026, owner: the chips did nothing): `Period ▾` / `Category ▾` / `Account ▾` each open Sheet/TxFilter, a pick list (the Language list's rows) — Period: This period and Last period (with their days, "24 Aug – 23 Sep"; calendar months without a payday), Last 3 months, This year, Everything (default); Category: All categories + every category; Account: All accounts + every account (name, masked IBAN). A pick closes the sheet; a chip with a choice shows it and is pressed. Every filter runs in SQL with the search and `To check`. Nothing left under the filters: "No transactions match these filters" with `Clear filters` (a search keeps its own "Nothing found for …").
Filter chips add **Rekening ▾**. Rows: a purchase seen in e-mail before the bank shows the category chip + `e-mail` chip + `in afwachting` (tight) chip; a BNPL purchase adds a **Klarna** chip and its plan on the second line ("3 × € 34,33 · volgende 5 okt"); a store order confirmed by mail shows `e-mail`. Empty state frame: "Nog geen transacties" + `Importeer CAMT`.

### 5.34 Transaction detail — variants
- **Fixed cost** (`TransactionDetail-Commitment`): card with toggle "Onderdeel van vaste last: Huur" (off = unlink), category, `Koppel bon` → Link-receipt sheet (5.42), bank description.
- **Pending purchase** (`TransactionDetail-PendingPurchase`): amount, merchant avatar, chips `e-mail` · `in afwachting` · `Klarna`; PurchasePlan block; explanation "Nog niet gezien op je bankrekening. Telt al mee in Kleding deze periode; wordt samengevoegd zodra de betaling verschijnt."; items from the mail; category; footer actions "Betaald met cadeaukaart of contant" / "Negeer deze aankoop".
- **Not found** (`TransactionDetail-NotFound`, id `tx-detail-notfound`): the id no longer resolves (stale link, deleted row). The back header stays, and the body is one EmptyState: `tx` icon, "Deze transactie is niet gevonden.", `Naar transacties`. Receipt detail, receipt review and fixed-cost detail (5.39) use the same state with their own icon, sentence and target ("Deze bon is niet gevonden." / "Deze vaste last is niet gevonden.", `Naar vaste lasten`).

### 5.35 Scan — additions
Receipt review: the store title ("Lidl, Veghel") is a button with a chevron that opens **Sheet/ReceiptStore** (title "Winkel", Field `Naam`, Field `Plaats`, `Opslaan`); a hand-typed receipt starts as "Bon" until named (§12 item 17).
Camera shows the pill "Nog een foto (lange bon)". Failure frame (`ScanFailed`): step list with the failed step in `over`, message, `Opnieuw` / `Handmatig invoeren`. Item edit sheet (5.43) adds product and subcategory (F35).

### 5.36 Plan — hub additions and empty state
Te bevestigen chips: "12 vaste lasten" · "2 inkomen" · "2 afzenders" (→ 5.37). Empty frame (`Plan-Empty`): EmptyState "Na het importeren vind ik hier je vaste lasten." + `Importeer CAMT`; every row "Nog niets".
**Since Clarity C6** the empty frame has the button `Add a source` (opens Sources) and four rows, Income, Fixed costs, Savings and Budgets, each "Nothing yet". What the bank shows is recorded without asking, so the "Te bevestigen" chips are gone (senders: Settings → Sources → E-mail).

### 5.37 Plan — To confirm: mail senders (F34)
Filter chip **E-mail · 2**. Explanation line "Alleen onderwerp en afzender zijn gelezen. Bij bevestigen leest Kompas de bestellingen van deze afzender." SenderCards with `Toevoegen` / `Blokkeren`. Toast "Afzender toegevoegd, 6 bestellingen gelezen".

### 5.38 Plan — Income
Rows per source with avatar: Salaris (chip `salarisdag`), Vakantiegeld (jaarlijks, mei), 13e maand (niet bevestigd, amount in ink-2). "Gezien" list of the last occurrences. Row tap → Income sheet. Every amount in "Gezien" has a "+" (`+ € 3.300,00`).
**Month unknown** (`plan-income-nomonth`, Clarity C6): a yearly income without a month counts in no period until the owner picks one. Its row reads "yearly" with "month unknown · Edit" (`link`) under it, and opens the sheet (`sh-income-nomonth`) on Yearly with no month chosen and an empty day; Save then stores no month.

### 5.38a Plan — Fixed costs
Groups in this order: Housing, Insurance, Subscriptions, then **Other fixed costs** (Overige vaste lasten): every fixed cost whose category is none of those three (a lease, a union fee, a school cost), so none is out of reach. The group shows only when such a cost exists. Chips `All` / `With an end date` (the fixed costs that have an end date, nearest notice deadline first) / `Yearly and quarterly` (`plan-fixed-yearly`, Clarity C6).
**Yearly and quarterly**: every cost that is not monthly, the next due month first, those without a known month last. Header "€ 165 per month set aside". Row: name, "yearly, July" (without a month only "yearly" or "quarterly"), the amount, and under it "€ 100 per month set aside". A cost that sets nothing aside counts in full in the period it is due; it shows its status there instead, as under `All`. A bill that stopped (quarterly: last seen more than 106 days ago, yearly: 380) reads "not seen for N periods" (`tight`) in both lists instead of what is set aside or the next day. The heading is the same figure as "Yearly fixed costs" under Left to spend; the rows are whole euros and may add up to a euro beside it. The right-hand column takes at most 55 % of the row, so the name keeps its place at large text. With no such cost: an EmptyState "Nothing yet" with `Add` (opens `sh-candidate`), no amount.

### 5.39 Plan — Fixed cost detail
Avatar + name + "Woningstichting · maandelijks, 24e"; card: amount, this cycle (`verwacht 24 sep`), category; **Verloop** card with a 12-month area sparkline and the change sentence ("€ 1.100 → € 1.150 sinds juli (+ 4,5 %)"); linked contract row; "Gezien" list; `Niet meer actief` → Dialog.

**Yearly and quarterly** (`plan-fixed-detail-yearly`, Clarity C6; demo: Holiday): under the name "yearly, July"; the card has Amount, **Due month**, **Set aside per month** (a third or a twelfth of the amount unless the owner types another; "Calculated automatically; adjust if you like"; a tap opens the edit sheet) and Category. "This period" shows only when the cost is due or paid in this period, or has stopped ("not seen for N periods", `tight`); History and Seen only once the bank has shown a payment. The edit sheet (`sh-candidate`) has the field Set aside per month under Day, only for quarterly and yearly; empty means calculated. **Month unknown** (`plan-fixed-detail-nomonth`): the line under the name is "yearly" alone and Due month reads "month unknown · Edit", the words of an income without a month; the edit sheet opens with no month chosen, and Save then stores none. The helper line shows only while the amount is the calculated one; a typed 0 stays 0 (nothing is set aside, the cost counts in full when it is due). Due month of a quarterly cost is the month it is due in next. A cost that is still an estimate (from the calendar or a former potje, until the bank shows its payment; also when edited) has no Household section.
**The name in the sheet**: a seeded cost shows its name in the language of the app; Save keeps the stored name unless the owner changed the text. The same holds for an income (§5.11).

### 5.40 Plan — Openstaand (liabilities, F23/F33/F34)
Under the header line, `How is this calculated?` opens `sh-explain-outstanding` (Clarity C6); both the line and the link do. Not shown while no balance is known.
Header "€ 412 bij 1 aanbieder · volgende termijn 5 okt". LiabilityCard for Klarna. **Aankopen** list: purchases with `e-mail` chip and plan line, "Betaal later · vervalt 28 sep", and the unknown case "Klarna (aankoop onbekend)" with a `?` chip and "gezien op bank 5 aug · wijs een winkel toe". **Andere aanbieders**: Riverty / in3 "herkend via e-mail zodra gekoppeld" with `Koppel e-mail`; ICS creditcard "maandoverzicht importeren". Sheets: Liability edit (asks "Eerste betaling gezien op 5 aug. Wat staat er nog open?"), Purchase add ("Klarna-aankoop": winkel, bedrag, plan, categorie; note "Telt nu volledig mee als uitgave, niet als eerste termijn."). Tapping the unknown row opens **Sheet/PurchaseAssign** ("Winkel toewijzen"; meta "Klarna-betaling van € 103,00 gezien op 5 aug. Bij welke aankoop hoort die?"; Field `Winkel`, AmountInput `Bedrag van de aankoop` prefilled with the payment, Segmented plan, category chips; note "Telt mee als uitgave op de dag van de eerste betaling; de termijnen verlagen alleen het saldo."; `Opslaan` → toast "Winkel toegewezen") — the purchase joins the list and the unknown row goes (§12 item 21).

### 5.41 Plan — Contracten
Rows with tiles: kind · provider, chip `loopt af 1 mrt` (tight), "€ 145 per maand · opzegtermijn 30 dagen"; Zorgverzekering row "overstappen 12 nov – 31 dec"; Ziggo "maandelijks opzegbaar". `Contract toevoegen`. Contract sheet: kind chips, provider, end date, notice days, linked fixed cost, "Melding 14 dagen vóór de opzegdeadline (30 jan) en op de dag zelf."
**Suggested** (Oct 2026, owner request): under `Contract toevoegen`, when any — section "Suggested", the meta line "These fixed costs look like a contract. Add the end date and Kompas reminds you before the notice deadline." and one ContractSuggestion card (the `.confirm` shell) per fixed cost: "Add a contract for Univé?", meta "Insurance · € 23 per month" (per month, a yearly premium ÷ 12), `Add` (opens the contract sheet with kind, provider and linked fixed cost filled in; the end date is the owner's) and `Not a contract` (hidden for good). A fixed cost qualifies when Jev's contract question (recurring kind fan-out, `recurring.jev@v2`: energy / health insurance / phone / internet / other insurance / other contract / none) answers a kind at the act band (≥ 0.80) and no active contract links it.

### 5.42 Sheets added
**Period** (`sh-period`, C5): This period and Last period with their days, the ten periods before those as chips, and a custom range (From, To and including; Apply). A period closes the sheet at once; Apply is off until both are dates, and the end is never after today. **Explain** (`sh-explain-money`, C5): "How is this calculated?" and the period; In, − Fixed costs and − Variable spending, each with its first four parts and then "3 more"; the total Kept; after the total, because it is not part of the sum, Saved to your own savings; and "Transfers between your own accounts are not counted". Every line and part opens where it comes from and is at least 48 px high. **The other Explain sheets (Clarity C6)** are the same component. **Left to spend** (`sh-explain`): Income this period; − Fixed costs with its four largest and "10 more" (a quarterly or yearly bill due in this period is one of them, by its name, for the part that was not set aside: in its first year, or when less than its share is set aside; the rest of it stands in the next line); − Yearly fixed costs with what each sets aside; − Savings (Buffer); − Instalments due with a quiet line per instalment ("Klarna · Zalando · 5 Sep · € 103,00"); − Variable spent; the total; per day. **Due** (`sh-explain-due`): Fixed costs and Instalments due that are still to pay in this period, each payment with its day; total Due this period. **Outstanding** (`sh-explain-outstanding`): one line per provider with its next instalment as a quiet line; no period, because it is what is owed now; a provider without a known balance is € 0,00 with "balance unknown · Edit". **Health** (`sh-explain-health`): Income received, Moved to savings, Buffer, Fixed costs and Discretionary, each with its share of the income received (the Buffer: the months it covers); no total, because they are not a sum. A quiet line has no hairline above it: it belongs to the line it explains.
**Accounts** ("Saldo per rekening": rows per account with tile, short name, masked IBAN · balance day ("NL•• •••• 1234 · gisteren") or, for a savings account, IBAN · its goal ("NL•• •••• 5678 · spaardoel Buffer"), amount; savings accounts "telt niet mee"; total "Saldo voor budget"; `Rekeningen beheren`) · **Link receipt** ("Bonnen zonder transactie, ± 3 dagen rond 24 aug"; rows; "Geen passende bon? Scan hem nu.") · **Item edit** (name on receipt, price, product with alias count, subcategory chips, "Wordt ook toegepast op 3 eerdere artikelen met dezelfde naam.") · **Goal edit** (target, per month, target date, balance source: savings account / manual; "Kompas controleert na elke salarisdag of de overboeking is gedaan.") · **Quiet hours** · **AI test result** (accuracy, speed, cost per 100, misclassified list) · **Provider picker** (preset seg, model, key).

### 5.43 Insights — Groceries (spend tree level 2, F35)
Header "Boodschappen · 24 aug – 23 sep", total with status chip. CoverageBar. **Subcategorieën**: RankedRows (Fruit, Zuivel & eieren, Snacks & zoet … Huishouden) with share bars, totals, deltas, `discretionair` chips on Snacks & zoet / Dranken / Kant-en-klaar, and the trailing "Zonder bon" row; header link "Stijgers" → 5.18a. **Mandje vergelijken** (F27) per store with coverage %.

### 5.44 Insights — Subcategory (level 3)
"Fruit · € 41,80 · 13 % van boodschappen · 9 bezoeken", chips "+ € 6,10 vs vorige periode" / "mediaan 6 periodes € 37". **Producten**: RankedRows with avatar initials, "6× gekocht", total, delta, trend. Note on canonical products ("bananen 1 kg" and "bio bananen" are one product).

### 5.45 Insights — Product patterns
"Banaan · Fruit", total, chip "+ € 3,10 vs vorige periode · stijgend"; 12-period area sparkline; **Patroon** card (bought 6× · usually Saturday; per buy 1,1 kg · € 2,37; price per kg now € 2,15; 6 periods ago € 1,89 · + 14 %; same month last year € 11,40); **Per winkel** bar pairs (Lidl € 1,99 /kg, Jumbo € 2,19, AH € 2,35); link "Product of subcategorie corrigeren" → Item edit sheet.

### 5.48 Inbox — alert kinds
Rows built for: recurring candidate · receipt to check · contract expiring · `purchase_pending_stale` ("bol.com € 103 niet gezien op je bankrekening — Betaald met cadeaukaart of contant? Anders vervalt de aankoop.") · `commitment_amount_changed` ("Netflix: € 12 → € 13,99") · `refund_received` · daily allowance · commitment paid · `savings_not_moved` · `leak_summary` · `calendar_upcoming` · bank renewed. Empty frame "Niets nieuws." Chat empty frame with four suggested prompts.

Clarity C10 (`Screen/Inbox-Missing`, `-PriceRise`, `-Budget`): a missing payment ("Netflix did not come through", "Cancelled?", `Yes, end it` / `No, wait`) and a price rise ("Netflix went from € 13,99 to € 15,99", `Update amount`) are questions. Budget rows are recorded notes at 80, 95 and 100 % ("Groceries has used its budget", `warn`), body "€ 400 of € 400 spent.".

### 5.49 Settings — hub (v2 order)
Server (`verbonden · 42 ms`) · Banken (`2 koppelingen · 1 verloopt`) · Bonnen (`Lidl ✓, AH ✓, Jumbo –`) · E-mail (`Gmail · 12 afzenders`) · AI (`DeepSeek`) · Importeren · Back-up · Telegram (`@kompas_mo_bot`) · Meldingen · Taal & thema (`English, licht`) · Diagnose · Over. Every row leads with a tile.

Sources with problems (`Screen/SettingsSources-Status`, Clarity C10): each kind row shows its worst source. Sub lines: "Consent until 14 Oct", "not updated for 3 days", "not updated yet". A `Sign in again` chip (tight) marks a mailbox or shop that is signed out; the Bank row carries a `Reconnect` button.

### 5.50 Settings — Server, Banks, Add bank, Bank accounts (F31)
**Server**: URL, API key, connection card (ok · latency · API version · last sync), `Test verbinding`. **Banken**: rows per connection (status chip `verbonden` / `verloopt over 3 dagen` tight from 14 days before the end, as Today; "expires in 1 day", "ends today" on the last day; the bank's own page shows the same chip, accounts, expiry, last sync) plus "Geïmporteerd (CAMT)"; `Voeg bank toe`; consent line. **Kies je bank**: search field, AspspPicker (live list, ABN AMRO pinned, `al gekoppeld` chip); tap → consent Dialog "Naar ING" → browser → back to Banken with toast. **Bank accounts** (per connection): status card, rows per account with kind chip (`betaal` / `spaar`), IBAN, last sync, balance, and a **Meetellen** switch; "Bankverzoeken vandaag: 2 van 4"; `Vernieuw toestemming`; `Verbinding verbreken` → Dialog. **Imported statements** (`settings-bank-imported`, 25 Dec 2026): the row of that name on Banks opens every account without a connection, from a statement or of a bank that was disconnected. "These accounts have no bank connection. A new statement updates them."; the same rows with the **Count** switch, IBAN, the day of the balance, balance; no kind chip but for a known savings account; under them what the switch does. Nothing to renew or disconnect.

### 5.51 Settings — Receipt sources (registry, F32)
Intro "Elke bron levert dezelfde bon. Een nieuwe winkel verschijnt hier zodra hij is toegevoegd." Rows: Lidl Plus, Albert Heijn (ingelogd, last sync, count, `Uitloggen`), Jumbo (`Inloggen` → WebView), **Foto** (`altijd aan`), **E-mail** (`verbonden`, `Beheer` → 5.52).

### 5.52 Settings — E-mail (F34)
**Set-up only** (Oct 2026): intro, Mailboxes (Add / Disconnect), one row `Senders` with the active count that opens Inbox → E-mail, and Privacy. The sender lists live in the Inbox (§5.22). Where this differs from the text below, this wins.
Intro (read-only, approved senders only, messages never stored). **Mailboxen**: rows (Gmail · masked address · `verbonden` · "alleen lezen · laatste sync 13:58 · 4 nieuwe" · `Verbreek` → Dialog); `Toevoegen` → Dialog with Gmail / Outlook / Andere (IMAP, server only). **Afzenders**: filter chips Actief · Voorgesteld (→ 5.37) · Geblokkeerd; SenderRows with avatar, address pattern, count, status chip. **Privacy** card with the redaction and wipe rules.

### 5.53 Settings — Telegram, Language & theme, About, Log viewer
**Telegram**: intro with the commands, bot card (`verbonden`, chat id, last message), token field, toggles "Meldingen via Telegram" / "Opdrachten toestaan", `Stuur testbericht`. **Taal & thema** (redesigned 27 Sep 2026, owner: the segmented controls were unclear): section `Taal` — a card list, each language written in itself (Nederlands, English, العربية; never translated), its name in the current language under it except on the one in use, a brand tick on the chosen row; section `Thema` — three previews side by side (Licht, Donker, Systeem = half light / half dark), each drawing that theme's own sky, paper and cards, selected with a brand border and radio; section `Cijfers` — **only in Arabic**: two rows `0 1 2 3` / `٠ ١ ٢ ٣` with a sample amount, and the choice is real: with Arabic‑Indic digits every number shown turns ٠–٩ (typed input accepts both); a note that amounts and dates follow the chosen language ("Amounts and dates follow the language you choose."). Checked in NL/EN/AR × light/dark. **Over**: stacked lockup, tagline, promise card, version, server, Licenties, Privacy. **Logboek**: filter chips, monospace LogViewer (always LTR), `Exporteer logboek`. Notifications adds the Quiet-hours sheet and shows all nine designs from §10. Backup `Herstellen` → Dialog. Diagnostics adds `Bekijk logboek`.

### 5.54 Te doen and the task sheet (27 Sep 2026 — spec `docs/superpowers/specs/2026-09-27-nav-drawer-and-mail-triage-design.md` §5)
**Te doen** (`todo`, route `/todo`, a hidden tab route with Vandaag active, like the Inbox; from the side navigation and from the `task_urgent` / `appointment_soon` notifications): back button Vandaag, title "Te doen", then the open items read out of mail in groups — **Vandaag & urgent** (a day of `startsAt ?? dueAt` today or earlier in Amsterdam time, or urgency 3), **Deze week** (the next six days), **Later**, **Zonder datum** — an undated item by urgency (3 → Vandaag & urgent, 2 → Deze week, else Zonder datum, most urgent first); an empty group is left out. Rows are ListRows (`row two`) with a `brand` tile — `i-calendar` for an appointment, `i-flag` for an action — the title as read from the mail (never translated; an empty one is "Mail van <afzender>"), l1 chips **Urgent** (urgency 3), **Klopt dit?** (needs check), **Gewijzigd** / **Geannuleerd** — all the plain `chip sm` (paper, `ink-2`), never a status colour: `fine`/`tight`/`over` mean budget status only; l2 "Afzender · morgen 10:30 · Plaats" (`vandaag` / `morgen` / "17 sep", an action's due day as "uiterlijk 17 sep", an appointment known by its day only as "op 17 sep" — or `vandaag` / `morgen`); sender names and places verbatim, times with Latin digits in an LTR isolate. Last, **Gedaan (n)** with a `Tonen` / `Verbergen` link, collapsed. **Empty** (`todo-empty`): EmptyState `i-todo` "Nog niets te doen." and, while the mail check is off, the one button "E-mailcontrole aanzetten" → Settings → AI.
**Task sheet** (`sh-task`): title, the one-line summary (`ink-2`, as read from the mail), chips, then kv rows Soort (Afspraak / Actie) · Wanneer · Uiterlijk · Locatie · Van (only those the item has). Sticky: **Gedaan** (primary) and **Niet relevant** (secondary) — both close the sheet and drop the item's pending reminder — and the text button **Open e-mail** (the message in Gmail or Outlook on the web; hidden when the item has no mail any more). A "Klopt dit?" item asks first: the line "Klopt dit?" and **Ja** / **Nee** in place of Gedaan / Niet relevant; Nee stores the feedback and dismisses the item, Ja stores it, clears the flag and shows the normal buttons.

### 5.55 Winkels, a store, and its sheets (28 Sep 2026 — spec `docs/superpowers/specs/2026-09-27-stores-design.md` §3)
**Winkels** (`stores`, route `/stores`, a hidden tab route with Vandaag active, from the side navigation's Winkelen group): back button Vandaag, title "Winkels", a search field "Zoek een winkel" (names and every spelling), filter chips **Uitgaven** (this period, default) · **Recent** · **A–Z**, then one list card of **StoreRows** (`row two`, 64 px, one line of meta so the virtualised list keeps one row height): the store badge (`.avatar.store` — the Avatar in the tile's 36 px box and radius, the first letter at 15 px on the category colour), the name as the data has it (never translated; its own direction, a Latin name never mirrors), l2 "12 aankopen · laatst 24 sep", at the end this period's amount (`t-amount`) over the sources (`.src-icons`, 14 px `ink-3`: `i-bank` bank, `i-receipt` store app, `i-camera` photo, `i-inbox` e-mail, `i-coins` pay later), and the chevron. A search with no hit: EmptyState `i-search` "Geen winkel gevonden." with "Wis zoekopdracht". **Empty** (`stores-empty`): EmptyState `i-store` "Nog geen aankopen." with "Importeer CAMT".
**Store** (`store-detail`, route `/stores/<key>` — any key of the store; from a Winkels row and from a transaction's, receipt's or order's shop name when the payee is a store): back button Winkels; the badge and the name (`t-title`); **StoreFigure** (card): kicker "Deze periode", the amount (`t-amount-xl`), "12 mnd € 1.809 · gem. € 37,69 per aankoop", 12 monthly bars (`.bars12.store`, 72 px; the current month in the category colour) over the first and last month. Then, only when there is one: the **insight line** (`t-meta ink-2`, the owner's model's one sentence); the **StoreSuggestion** card (`.confirm` shell: "Is 'AH XL Veghel' dezelfde winkel als Albert Heijn?" with **Ja** / **Nee**, an AI match between 0.50 and 0.80); **Openstaand** (pay-later: tile `i-coins` in `openstaand`, the provider, "volgende termijn 5 okt", the remainder → Openstaand). **Aankopen** by month (`.day-head`: the month — with its year when not this year — and its total), each month one card of **StorePurchaseRows** (`row two`): the day and plain source chips (Bank, App, Foto, E-mail, Achteraf betalen; "nog niet afgeschreven" for a receipt or order not on the bank yet), l2 the item count or "terugbetaald", the amount at the end (a refund as an incoming amount, "+ € 2,49", in `fine`), the chevron when the row opens its transaction, receipt, order or Openstaand; at most 100 rows a month, then a text button "Toon meer". **Vaak gekocht**: the top 5 receipt and order lines (name, "12×", total). **Namen**: every spelling (tile with its source icon in `ink-2`, the spelling as written, "sinds 3 mrt · 124× · laatst 12 sep", at the end how it joined: "bankkoppeling", "AI 92 %", "door jou"); three shown, the rest behind the section link "Alle namen (5)" / "Verbergen". **Beheer** (ListRows): Categorie wijzigen (the category sheet for the whole store — no "apply to earlier" switch: every key follows), Naam wijzigen, Samenvoegen met…, Namen splitsen (only when the store has more than its own key).
**Sheets** (EN references over Today): `sh-store-rename` — title "Naam wijzigen", the name field (1–40 characters), "Kompas houdt deze naam aan; de AI vervangt hem nooit.", sticky Opslaan (waits for a name: `.btn:disabled`, 45 %). `sh-store-merge` — title "Samenvoegen met…", "Kies de winkel die dezelfde is. Zijn namen en aankopen komen hierheen.", the search field and the other stores A–Z (badge + name rows, at most 50); choosing one replaces the list with "Jumbo samenvoegen met Albert Heijn?" and sticky Samenvoegen / Annuleren. `sh-store-split` — title "Namen splitsen", "De namen die je aanvinkt, worden weer een eigen winkel.", one row per joined key (`role="checkbox"`: source tile, its most seen spelling, how it joined; ticked shows the picker's `brand` check), sticky Splitsen (waits for a tick). Every choice here is the owner's for good: no later link or AI answer undoes it.

### 5.58 A shopping list and its prices (Clarity C11 — `list-detail-prices` and its states, `s-shopping`, `sh-plan`, `sh-item-prices` and its states)
**What Kompas may say.** The search does not give every product a shop sells, so a shop can be cheaper than Kompas knows. The words are therefore **Cheapest found**, never "best", and nothing is said to save an amount. A claim is made only when it holds whatever Kompas does not know about the products it did find: a guess at its dearest, a pack of an unknown size between half and twice as much (for an item in kilos or litres nobody knows at all, and nothing is said that leans on such a pack), a product that is perhaps the one at its cheapest. "Cheaper" means € 2 or more.

**The whole list per shop** (`ShopTotals`, a card under the plan teaser, only after a check, only with two shops or more on the list and a price for at least 70 % of it): title "The whole list per shop", one `PriceLine` row for every shop of the list with the badge, the name and the total at the end; the shops that have everything first, the cheapest first, then those that lack something, then those without any price ("no price" and a dash; they are no rivals). Under the name, as chips: **Cheapest found** (brand) on the first row, at most once; "1 estimated"; "1 item without a price" (the shop may well sell it). Below the rows at most one sentence that explains, then **Cheaper at two shops:** with the two names when that holds against every single shop that has or perhaps has the whole list, then always the quiet line "From the prices Kompas found." (`t-small ink-2`). No amounts in the sentences.

| State | Frame | What differs |
|---|---|---|
| A cheapest shop | `list-detail-prices` | the chip, and the line about two shops when it holds |
| None can be named, the most usual outcome | `list-detail-prices-unsure` | no chip; "The difference is too small or too uncertain to name the cheapest shop."; with a product that is perhaps the one also "Products marked "alternative?" can change that: open one and say whether it is right."; the line about two shops only when no single shop, that perhaps has everything too, comes within € 2 of it |
| A shop did not answer | `list-detail-prices-noanswer` | the banner that names the shop, with Try again; no chip, no line about two shops, no guess for what that shop was not asked; "No cheapest shop is named, because Jumbo did not answer." |
| Questions were left out | no frame | no chip; "No cheapest shop is named, because not all prices were checked." |
| Changed during or since the check, or past midnight | `list-detail-prices-changed` | nothing is named, also when the list is changed back; "The list or the day changed after this check. Check again to compare the shops." Once its first prices are six hours old they drop out one by one: then there is no card |
| No AI key | `list-detail-prices-nokey` | a banner with **Add a key** (Settings → Assistant); only products with exactly the same name and the owner's receipts count, so usually no card. When nothing counts at all the page is still this one, without a plan: the owner can say of each product what it is |
| No connection | `list-detail-offline` | no card: nothing can be compared now |

**The plan.** The teaser says "Suggested plan", its total and its shops. The sheet's three plans are "Two shops", "Cheapest per item" and "One shop"; each has its total, its shops, "11 of 12 items priced", "1 estimated" when it holds a guess, and the chip "cheaper than your usual shop" when that holds. A chosen plan whose prices are of an earlier day (`list-detail-plan-old`) keeps its amounts, says "These prices are from 6 Sep." with Check again, and is no longer called cheaper; **Change plan** is there only while the shops' prices are kept (six hours). Not once part of the list is paid, nor, for a plan of only price-file prices, on the day of the check: the file has nothing newer. Check again ends the plan on the phone that has it: the new prices show, and the owner chooses again. A row of a chosen plan says where its own price came from, "Estimated" for a guess. A plan from before Kompas kept the day of its prices is dropped, with "Check again before you go to the shop."

**Where a price comes from.** Icon and words per source: shop app (`store`), price file (`file`), the owner's receipts (`receipt`, with the day). Lidl has two: its offers from the app, other prices from receipts.

**An item's prices.** The line under the title says "Cheapest found: Lidl", by the rules of the whole list: another shop has a price too, and Lidl costs no more than any other shop can ask on the shelf, at the till and for as much, whatever is not known about sizes or products that are perhaps the one. A guess is not found, so it is no rival. The line is left out while a question about Lidl itself is open, while a check runs, when questions were left out, when a shop did not answer and when the list changed since. The shops stand with the cheapest first, one whose sources disagree before them. A guess (`sh-item-prices-estimated`) has the chip "Estimated", "based on the other shops", no source icon, and is never the cheapest; the note says so. A product that is perhaps the one (`sh-item-prices-alternative`) stands under "Is this it?" with two equal buttons, **This is it** and **Not this**. The answer counts for this product in every later check, a toast offers Undo. An answered product (`sh-item-prices-answered`) stays under "Other products found", the cheapest first, with "your answer: this is it" or "your answer: not this" and **Change**, which makes it a question again. **This is it** is only there when it makes the product the price of its shop: not for a pack whose size nobody can read at a shop that has one with a size; that one says "not counted: size unknown" and has only **Not this**; one the owner said yes to before says so too. The same product from the shop's app and the price file is one question. At large text (from 150 %) the buttons stand under each other. Only a product that would be cheaper than its shop's price, or that is all the shop has, gets the buttons, at most three of a shop at a time: first those the classifier doubted, the cheapest first, then those nobody judged. Their price is that of the quantity on the list. Other sizes and dearer products stay under "Other products found", without them. On the list the row of such an item has the chip "alternative?".

**The Shopping page.** A list without a plan shows, in place of the dash, the total of the cheapest shop found, "cheapest found" and the shop's name; with a guess in it "cheapest found, estimated". These words take 45 % of the card at the most and wrap; when less than 88 px (at the size of the text) is left for the name, they go under it, at large text over the whole width. It goes when the list, its shops or the day change, and after six hours.

---

## 6. Flows to prototype (clickable paths)

**A. First run** — Today (empty) → banner 1 → Import → pick file → progress → result → Today (data, banner 2) → Income sheet (prefilled "€ 3.300 op de 24e, gevonden 6×") → Bevestigen → Today (banner 3) → To confirm queue → swipe 3 cards, tap 1 to edit → Today (hero live, banner 4) → Bank → browser → callback → Today (SyncStatus "bijgewerkt").

**B. Daily open** — cold start → Today renders from cache instantly → SyncStatus "bijwerken…" → hero counts to new value → "Te bevestigen [1 bon]" chip appears → tap → receipt review → Bevestigen → Today.

**C. Scan a receipt** — FAB → camera → shutter → processing (3 steps) → review (one mismatch → edit price) → Bevestigen → toast "Bon opgeslagen, gekoppeld aan Lidl € 34,18" → Today.

**D. Can I afford it?** (Clarity C7) — Today → `Can I afford it?` → Headphones, 249 → "Not yet. It fits on 24 Sep." → `Save as wish` → toast → on 24 Sep at 18:00 the notification "Time to decide on a wish" → Decide sheet → `Let it go`.

**E. Payday** — notification 08:00 "Salaris verwacht vandaag" → Today with payday banner → `Open ABN AMRO` → (external) → back → next day sync → banner gone, Buffer progress + € 250 → (alt) 3 days later inbox "Sparen niet gezien deze periode".

**F. Sunday review** — notification → Weekly review → tap "4 transacties zonder categorie" → Transactions (filtered) → fix two → back → `Klaar`.

**G. Fix a category** — Transactions → row → Wijzig → CategoryPicker (toggle "ook eerdere") → toast with undo.

**H. Plan proposal** — Plan → Budgetten → `Voorstel maken` → Proposal → edit one row → `Toepassen` → Budgetten updated → Today rulers updated.

**I. Bank consent expiring** — notification (3 days) → Settings → Bank (`tight` status) → `Vernieuw toestemming` → browser → callback → status `verbonden tot …`.

**K. Add a bank (F31)** — Settings → Banken → `Voeg bank toe` → search → ING → consent Dialog → browser → Banken (ING row `verbonden`, toast "ING gekoppeld, 1 rekening") → tap → accounts → switch "Meetellen" for the savings account → Today balance row → Accounts sheet shows the new account.

**L. Mail sender discovery (F34)** — Inbox / Plan chip "2 afzenders" → To confirm (E-mail) → `Toevoegen` on bol.com → toast "6 bestellingen gelezen" → Transactions shows the bol.com purchase with `e-mail` · `in afwachting` → tap → Pending purchase detail → Plan → Openstaand shows it under Klarna with its plan.

**M. Klarna purchase without mail (F33)** — Transactions row "Klarna" (termijn 1 van 3) → Plan → Openstaand → "Klarna (aankoop onbekend)" → `Saldo aanpassen` sheet asks the outstanding balance → `Aankoop toevoegen` assigns the shop.

**N. Where did the money go (F35)** — Money → What changed → "Where did the money go?" under Compare → a Rising row → back → Money → By category → Groceries → Shopping → Products → Groceries (subcategories, coverage, basket) → Fruit → Banaan → patterns → `Product of subcategorie corrigeren` → Item edit sheet → Opslaan.

**O. Contract expiry (F24)** — Inbox "Energiecontract loopt af op 1 mrt" → Plan → Contracten → Eneco row → Contract sheet → Opslaan.

**P. Destructive actions** — Settings → Banken → ABN AMRO → `Verbinding verbreken` → Dialog (Annuleren focused) · Back-up → `Herstellen` → Dialog · Receipt detail → `Verwijder bon` → Dialog.

**J. Lidl login** — Settings → Bonnen → Lidl `Inloggen` → WebView → done → status ✓ → next sync shows receipts.

**K. Add a second bank** — Settings → Banken → `Voeg bank toe` → picker (search "bunq") → browser consent → callback → connection block with accounts; toggle the joint account off → Today balance row now "2 rekeningen ›" → sheet shows both.

**M. AI key** — Settings → AI → pick Gemini → paste key → `Sleutel testen` → "geldig, 12 modellen" → defaults pre‑selected → back → Today banner 5 gone → next sync categorises the 140 unknown merchants.

**N. Connect e‑mail** — Settings → E‑mail → `Mailbox toevoegen` → Gmail → browser → back → 90‑day scan progress → "23 aankopen, 2 afzenders voorgesteld" → Zalando `Toevoegen` → Transactions shows a pending bol.com order from today in `ink‑2` → Today safe‑to‑spend dropped by € 61 → two days later the Mollie bank row arrives → the row is now "bol.com € 61,00" with items.

**L. Klarna via e‑mail** — Plan → Openstaand → Klarna → `Koppel e‑mail` → Settings → E‑mail (Gmail OAuth, Klarna pre‑listed) → back → next sync: purchase "Zalando € 103, 3 × € 34,33" appears in Transactions with Klarna chip; Openstaand shows € 412 with "bank ✓" "e‑mail ✓" chips; 3 days before the instalment a notification "Klarna € 34,33 op 5 okt".

---

## 7. Copy and tone rules
- Sentence case everywhere. No exclamation marks. No emoji in the UI (notifications may use none either).
- Verbs on buttons say what happens: "Bevestigen", "Opslaan", "Koppel ABN AMRO", "Scan bon", "Zet op wensenlijst". A flow keeps the same verb: `Bevestigen` → toast "Bevestigd".
- Never judge: not "weer", "nog steeds", "alleen maar", "helaas". Not "goed bezig!". State the fact and the owner's own target.
- Numbers first in any sentence that has one: "€ 96 van € 90, 6 over" not "Je bent 6 euro over je budget van 90".
- Errors say what happened and what to do: "Bank niet bereikbaar. Je gegevens zijn van gisteren. Probeer later opnieuw." Never "Er ging iets mis".
- Empty states are instructions with a button, one sentence.
- English strings mirror the Dutch exactly in tone; no marketing voice in either.

## 8. States — conventions that apply to every screen
- **Loading**: never a full‑screen spinner after first paint. Data renders from cache; only the SyncStatus indicates work. Sheets that must compute (Check, Proposal) show a 16‑px inline spinner next to the result area.
- **Empty**: EmptyState component; one sentence + one button.
- **Error**: inline text in `over` with the recovery action; toasts only for transient confirmations (2.5 s, bottom, above the tab bar).
- **Needs review**: a small "?" chip; never a red badge. A count chip on Today aggregates them.
- **Stale**: SyncStatus in `tight` after 3 days without a successful bank sync; Today keeps working.
- **Offline**: nothing special except SyncStatus "offline"; everything reads from local data.
- **Destructive actions** (disconnect bank, restore backup, delete receipt): confirmation dialog with the consequence in one sentence and a `sheet`‑styled cancel as the default focus.

## 9. Accessibility & localisation
- Touch targets ≥ 48 px; row taps span the full row.
- Dynamic type: layouts survive 130 % font scale; the hero may wrap cents to a second line at ≥ 150 %.
- Colour is never the only signal: PaceRuler also shows "over" text and the "+ € 32"; verdict lines carry the word.
- Screen‑reader labels: amounts read as "412 euro 30"; PaceRuler reads "Boodschappen, 312 van 480 euro, op schema".
- Reduce motion respected.
- Dutch and English string tables; Dutch number/date formats in both languages (owner lives in NL). Currency always EUR.

## 10. Notification designs
| Kind | Title | Body | Action |
|---|---|---|---|
| Daily allowance | `€ 23 vandaag` | `Nog 11 dagen tot salaris. Vaste lasten zijn gedekt.` | — |
| Commitment due | `Huur € 1.150 op donderdag` | `Saldo na overige vaste lasten: € 1.340.` | — |
| Commitment risk | `Huur komt in de knel` | `Op donderdag kom je € 210 tekort. Open Kompas voor opties.` | Open |
| Payday | `Salaris verwacht vandaag` | `Zet € 250 apart voor Buffer.` | Open ABN AMRO |
| Wish decide | `Tijd om over een wens te beslissen` | `Open Kompas om te zien of het nu past.` (Clarity C7: a locked phone shows no name and no price, and does not say that it fits; the Inbox has both, and `Open het om te zien of het nu past.`) | Beslissen |
| Weekly review | `Weekoverzicht klaar` | `2 minuten. 4 transacties om in te delen.` | Open |
| Contract | `Energiecontract loopt af op 1 mrt` | `Opzegtermijn tot 30 jan. Vergelijk aanbieders.` | — |
| Bank expiring | `Bankkoppeling verloopt over 3 dagen` (`… over 1 dag`, `Bankkoppeling eindigt vandaag`) | `Vernieuw je toestemming in Instellingen.` | Vernieuwen |
| Stale data | `Kompas is 3 dagen niet bijgewerkt` | `Open de app om je transacties op te halen.` | — |
| Liability due | `Klarna € 34,33 op 5 okt` | `Saldo na vaste lasten: € 1.210. Past.` | — |
| Subscription price change | `Netflix is nu € 13,99` | `Was € 11,99. Vaste last bijgewerkt.` | — |
| AI accuracy dropped | `AI‑nauwkeurigheid gedaald` | `12 % van de categorieën gecorrigeerd. Voer een test uit.` | Testen |
| Pending purchase stale | `bol.com € 61 niet gezien op je bank` | `Besteld 12 aug. Betaald met cadeaukaart of contant?` | Bekijken |
Quiet hours 22:00–07:00 for everything but "Commitment risk" and "Bank expired".

---

## 11. Prototype plan

### 11.1 Prototype status (13 Sep 2026)
All frames below exist in the clickable prototype, in English, Dutch and Arabic, light and dark: Today (data · first run · payday + Sunday · negative + stale · no payday) · Transactions (list · empty) · Transaction detail (default · fixed cost · pending purchase) · Receipt detail · Scan (camera · processing · failed · review) · Plan (hub · empty · To confirm · To confirm mail senders · Income · Fixed costs · Fixed cost detail · Due · Savings · Budgets · Proposal · What-if · Wishlist · Openstaand · Contracten) · Money (overview · What changed · Receipts · Product prices · Category) · Products (Groceries · Subcategory · Product) · Health · Inbox (list · empty) · Weekly review · Chat (thread · empty) · Settings (hub · Server · Banken · Kies je bank · Bank accounts · Bonnen · WebView login · E-mail · AI · Importeren · Back-up · Meldingen · Telegram · Taal & thema · Diagnose · Logboek · Over) · Sheets (Check · Wens · Contant · Income · Candidate · CategoryPicker · Hoe is dit berekend · Decide · Accounts · Link receipt · Item edit · Provision · Goal · Liability · Purchase add · Contract · Quiet hours · AI test · Provider · Passphrase) · Dialogs (inactive · restore · disconnect bank · delete receipt · consent · add mailbox · disconnect mailbox) · Design-system page (tokens, type, icons, components, Figma mapping).

Not in the prototype (server-side or trivial): Telegram message layouts, the share card (see brand board), pull-to-refresh gesture, long-press gestures (the quick category sheet is reachable from the row).

### 11.2 Demo dataset (use these exact values so screens are consistent)
- Accounts: ABN AMRO betaal `NL•• •••• 1234` (in budget), ABN AMRO spaar `NL•• •••• 5678` (linked to Buffer), bunq `NL•• •••• 9012` (in budget, € 240,15). Payday: 24th. Salary € 3.300,00 into the ABN AMRO betaal account (raised on 24 Aug 2026; the 24 jul and 24 jun credits keep their old amounts). Cycle: 24 aug – 23 sep; today 13 sep; 11 days left; balance € 1.812,40 as of yesterday.
- Fixed (monthly): Huur € 1.150 (24th), Energie (Eneco) € 145 (1st), Zorgverzekering € 142 (28th), Odido € 27 (15th), Ziggo € 52 (10th), Sportschool € 29 (1st), Netflix € 12, Spotify € 11, Gemeente (quarterly) € 95, Autoverzekering € 68. Fixed due this cycle € 1.830; paid so far € 680; remaining € 1.150 (rent).
- Yearly fixed costs: Vakantie € 1.200 (July) → € 100/mo; Eigen risico € 385 (January) → € 32/mo; APK/onderhoud € 400 (April) → € 33/mo. Total € 165 set aside. They are not in the € 1.830. Gemeente and Brabant Water (quarterly, € 95 and € 29) set nothing aside, so they count in full in the € 1.830.
- Goals: Buffer target € 3.000, saved € 960 (32 %), € 250/mo.
- Budgets (limit / spent so far / Nibud): Boodschappen 480 / 312 / 420 · Uit eten 90 / 96 / 60 · Bezorgd 60 / 44 / — · Koffie & snacks 40 / 31 / — · Vervoer 120 / 41 / 110 · Kleding 150 / 96 / 70 · Overig 80 / 22,70 / —. Overig spent € 22,70 renders as € 23; the 70 cents are real.
- Safe to spend: 3.300 − 1.830 − 165 − 250 − 642,70 (variable spent) = **€ 412,30** → **€ 37** per day (11 days; € 412,30 ÷ 11 = € 37,48, shown in full only in the "Hoe is dit berekend?" sheet — the hero meta floors to whole euros per day). Since Clarity C1 the instalments due in the period are taken off too: − 103,00 (Klarna · Zalando, 5 sep) = **€ 309,30** → **€ 28** per day (€ 28,12).
- Liabilities: Klarna € 412 outstanding — purchases: Zalando € 103 (3 × € 34,33, next 5 okt), Coolblue € 309 (30 dagen, due 28 sep); paths active: bank ✓, e‑mail ✓.
- Contracts: Energie ends 1 mrt, notice 30 days. Zorgverzekering switch window shown.
- Wishes (Clarity C7): Sneakers € 80 (fits now), Headphones € 249 (fits on 24 Sep), Headphones € 25 and Groceries € 30 (fit now); € 384 in wishes. "Can I afford it?" on 13 Sep: € 309,30 left for 11 days, usually € 30,71 a day, € 27,00 (Odido) still to pay; the next period has € 870,00, those after it € 1.179,00 (the same as Due, §5.9a).
- E‑mail: Gmail connected, 14 senders active; purchases this cycle: bol.com € 61,00 (pending, today), Coolblue € 309 (Klarna), Thuisbezorgd € 24,50 (matched); Netflix invoice shows price change € 11,99 → € 13,99.
- Receipts: Lidl 12 sep € 34,18 (7 items: 2 snack, 1 drink), AH 10 sep € 67,42 (14 items), Jumbo photo 8 sep € 23,90.
- Groceries tree (this cycle € 540,20; prev € 480,10; median € 512; 78 % with receipt): Zuivel & eieren € 84,30 (eieren € 21,40, 4×, € 0,36/stuk was € 0,32) · Fruit € 62,10 (banaan € 14,20, 6×, +€ 3,10, stijgend; aardbeien € 9,80; appels € 8,40) · Snacks & zoet € 58,40 (+€ 21, paprika chips € 11,90) · Groente € 55,00 · Brood € 38,20 · Frisdrank & koffie € 31,60 · Kant‑en‑klaar € 29,00 (+€ 12) · Alcohol € 22,10 (−€ 15) · Huishouden € 24,00 · Zonder bon € 118,00. Changes: ▲ Snacks +€ 21, ▲ Kant‑en‑klaar +€ 12, ▼ Alcohol −€ 15.
- Leaks: Koffie (Coffee Company) 9× € 38; Thuisbezorgd 3× € 44; snacks/drank op bonnen € 71.
- Health (last period, income € 2.450): spaarquote 6 %, buffer 0,4 mnd, vaste lasten 75 %, discretionair 18 %. This period, shown on Savings since Clarity C6 (income € 3.300): 250,00 to savings = 8 %; Buffer 960,00 = 0,4 mnd (1.830,00 fixed + 570,00 usual variable spending); fixed costs 1.830,00 = 55 %; discretionary 289,70 (eating out 96, delivery 44, coffee 31, clothing 96, other 22,70) = 9 %.
- Inbox: 3 unread — "Added to your plan: Disney+ € 8,99 per month", "Energy ends on 1 Mar", "bol.com receipt recorded" — and seven read ones, Netflix to the renewed bank connection. A yearly cost raises no alert here: an estimate has one notice 30 days ahead, and none of the demo's is that near.

### 11.3 Prototype acceptance
Someone who has never seen the app can, in under a minute each: say how much they can spend today and why; scan a receipt and fix a line; confirm a detected fixed cost; check whether an € 80 purchase fits. If a screen needs explaining, the screen is wrong.

---

## 12. Decisions taken (13 Sep 2026)
1. Light-first as specified, dark as a real night palette (not an inversion). Both built.
2. Hero meta line shows whole euros per day; the exact figure only in "Hoe is dit berekend?".
3. (Superseded by Clarity C2: the + button above the five-tab bar opens the Add sheet, and Scan is its first row.)
4. Chat stays a header icon (also an empty state with four prompts).
5. All three quick actions (Check / Wens / Contant) stay; a Klarna purchase is added from Openstaand, not from Today.
6. Notifications follow the app language.
7. Visual direction: colourful (§1.3) replaces the passbook restraint. Mark C "Dial". Store suffix "safe to spend". Western digits. English default, Dutch and Arabic peers.
8. Per-day allowance = safe-to-spend ÷ days left, floored (17 Sep 2026). The prototype's "€ 23 per dag" is corrected to "€ 37 per dag".
9. Pre-purchase check follows phone spec §11.5 (17 Sep 2026): € 80 in Kleding is `tight`, not `fine`.
10. Tokens `camera` and `hero-negative-1` added (17 Sep 2026); the prototype's `.camera` and `.hero.negative` rules carry no colour literals any more.
11. Demo salary € 3.300 from 24 Aug 2026 (18 Sep 2026, ruling A).
12. Light-mode redesign of Today, Transactions, Insights and Chat (24 Sep 2026, proposed — pending owner review): hero 52/56 on radius 24 with the "Hoe is dit berekend?" pill; FigureTile, PeriodBar, StackBar and the pill CycleSelector added; BarPair full width; TransactionRow limited to one category chip + one status chip; comparisons and reference lines never in status colours; chat answers structured (figure, sentence, provenance, action). v2 the same day: Sky header, CompassRing, CategoryTile grid, DayBars, Breakdown donut, MiniBars in chat; v3: shorter sky, allowance line, tracks and sparkline in tiles. Tokens changed: `text/hero`, `text/amount` (600), `radius/hero`; added `amount-xl`, `figure`, `kicker`. Findings and before/after in `docs/design-audit-2026-09-24.md`.
13. Identity refresh (24 Sep 2026, proposed — pending owner approval): Fraunces + Manrope (Noto Naskh / Noto Sans Arabic), pill chips, radius 14/20/28 (§1.3, §2.2–2.3). A plum/cream palette was tried the same day and rejected by the owner: **the blue palette stays** (§2.1 unchanged).
14. Compass identity in the screens (24 Sep 2026, proposed): rose watermark on the sky, dial bezel + north tick + needle on the hero ring, the logo's diamond as the pace needle on rings and rulers and above today on DayBars, a bezel on the Breakdown donut, a north index above the active tab (§4 Sky, CompassRing, PaceRuler, DayBars, Breakdown; TabBar).
15. Blue-only categories (24 Sep 2026, owner ruling): category tokens become shades of blue; status, income and outstanding keep their colours; chip/avatar text mixes the category colour 70 % with ink for contrast (§1.3, §2.1). New token group `font` (`sans`, `display`, `sans-ar`, `display-ar`); text tokens carry their family and role. The app still loads IBM Plex — swapping the font packages is part of the implementation PR.

16. Backup passphrase sheet (27 Sep 2026, proposed — pending owner review): §5.29 named "passphrase set/change" but no sheet existed. Sheet/Passphrase follows the Quiet hours / Income sheets (title, meta line, Field ×2, Switch, sticky primary button) with no new tokens or components; its enter mode reuses the same sheet with one field (§5.29). First‑run banner 6 (§5.1) is `info` with "Later" for the first 7 days after the first import, then `tight` with "Na 7 dagen verplicht" and no "Later".

17. Follow-ups the owner asked to build (27 Sep 2026, owner request — the owner asked for the UI to be created or updated): the candidate's category is picked in the category sheet's pick mode with the fixed-cost categories (§5.10); a yearly income has a Maand chip field (§5.11); a potje's Soort is stored (§5.11); Budgetten gets the Nibud profile line and Sheet/NibudProfile (decision #7) and a limit editor, Sheet/BudgetEdit (§5.11); receipt review's store title opens Sheet/ReceiptStore (§5.35); the leak alert copy (§5.22); "voor op schema" has EN "ahead of pace" and AR "متقدّم". No new tokens or components: every sheet reuses Field, AmountInput, Segmented, pill chips and the sticky primary button.

18. Inbox copy for the alert kinds §10 and the prototype do not show (27 Sep 2026, proposed — pending owner review, Phase 6a): `pace_warn` "Kleding loopt voor op schema" / "€ 120 van € 150 uitgegeven."; `over_budget` "Uit eten boven budget"; `income_missing` "Salaris nog niet ontvangen" / "€ 3.300 verwacht op de 24e."; `commitment_missing` "Ziggo € 52 niet gezien" / "Verwacht op 10 sep."; `unusual_transaction` "Albert Heijn € 120" / "Meer dan twee keer je mediaan hier (€ 45)."; `large_transaction` "Grote uitgave: Garage € 300" / "Geen vaste last. Controleer de categorie."; `liability_due` body "Je saldo na vaste lasten dekt deze termijn niet." (the rule fires only when it does not fit); `calendar_upcoming` body "€ 400 verwacht."; `receipt_needs_review` body "Controleer de artikelen en het totaal."; `receipt_source_failing` "Lidl Plus haalt geen bonnen op" / "Drie keer mislukt. Log opnieuw in of scan de bon."; `cycle_summary` "Periode 24 jul – 23 aug afgesloten" / "Inkomen € 2.450, uitgegeven € 2.300, gespaard € 150."; expired bank "Bankkoppeling verlopen". Tone per phone spec §12.3; EN/AR through the prototype rules.

19. Phase 6a additions not on the prototype (27 Sep 2026, proposed — pending owner review): Settings → Diagnose gets a Meldingen section outside demo (Toestemming toegestaan / geweigerd / nog niet gevraagd, Gepland N, the next five scheduled notifications); Sheet/ContractEdit for a stored contract gets a secondary Verwijderen button and inline errors "Vul een aanbieder in." / "Vul een datum in als 1-3-2027."; a real contract row reads "<soort> · <aanbieder>" with its second line composed from its dates (the five shapes of §5 PlanContracts, without the amount when no fixed cost is linked).

20. Phase 6b on real data, not on the prototype (27 Sep 2026, proposed — pending owner review): Sheet/Check shows a shared product title as a meta line under its title; Sheet/Wish takes that title as its name and shows "Beslis over 14 dagen" from € 250; Sheet/WishDecide outside demo shows "Geparkeerd op <dag>" and a fresh verdict; Sheet/Cash lists the five cash categories whether or not they are budgeted; Weekoverzicht hides "Waar ging het geld heen?" until Phase 8 writes it and shows "Niets op te ruimen." when there is nothing; Today's payday banner uses the demo's copy with the real amount and standing-order day.

21. Sheet/PurchaseAssign (27 Sep 2026, owner request — "add the missing screen"): naming the shop of a bank-only BNPL payment on Plan → Openstaand (§5.40). Built from PurchaseAdd's parts (Field, AmountInput, Segmented, pill chips, sticky primary button); no new tokens or components. The purchase is dated on the first payment seen; while the provider's balance was never entered, it becomes the purchase minus the payments already seen.
22. Screen/Chat-Live and Dialog/chat-confirm (27 Sep 2026, Phase 8): the chat's real states — a model answer without a figure card, a question in progress, and the confirmation every chat write waits for. Built from ChatBubble, the provenance line and Dialog; no new tokens or components. Its visual route stays `planned`: the live states need a configured provider, so the demo keeps the fixture thread.

23. Import revisit (3 Oct 2026, owner request): Settings → Import chooses the bank first for its download steps (Bank connect's banks plus "Andere bank"), advises at least 3 months, and ends on a summary per account (period, rows, money in and out), the skipped files with their reason and a warning under 3 months (§5.28). New component HowToSteps (an ordered list; no new tokens). The transaction detail's meta line names how the row was paid (§5.4). Every credit shows its "+" (a refund or a transfer in as well as income), so money in never reads as spending.

24. Clarity C6 (24 Dec 2026): Plan has Due and Left to spend as rows; Savings holds the goals, the Buffer and Health; yearly and quarterly costs are fixed costs with an amount set aside per month (§5.9a, §5.11, §5.38a, §5.39). Income expected by a day counts in "Left after". Certain and Likely are neutral chips. No new tokens.

25. Clarity C7 (25 Dec 2026): "Can I afford it?" replaces Sheet/Check and Sheet/Wish (§5.12, §5.13; it takes the place of item 20 for both). The words are Yes, you can. / Not yet. / No, not now.; the category is no longer asked. A yes needs room in Left to spend and the money on the accounts. "Save as wish" stands only beside a day on which it fits. The frames `sh-afford-*` show the demo household with one figure changed for each (another balance, a bill of € 526 or € 1.500 on 15 Oct, a shared bill of € 240 on 20 Sep). No new tokens or components: Field, AmountInput, Segmented, Switch and Verdict.

### 12.1 Conflict with the build spec
`kompas-build-spec.md` §12.2 (dark-mode default, system font, `#4F8CFF` accent, hairlines instead of shadows) predates this document and is superseded by §1–§2 here and by `docs/brand-guidelines.md`. The implementing agent must take tokens from this spec and the prototype's `:root` blocks, and use the font tokens (`font.display` Fraunces, `font.sans` Manrope, Arabic Noto Naskh / Noto Sans Arabic since the 24 Sep 2026 identity refresh; IBM Plex before it).
