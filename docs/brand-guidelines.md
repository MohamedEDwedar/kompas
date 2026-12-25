# Kompas — Brand Guidelines

Source of truth for the Kompas identity. The prototype (`prototype/kompas.html`) and the Figma library derive from this file.

## 1. Name

- **Name:** Kompas. Dutch for compass; reads as "compass" in English; transliterated **كومباس** in Arabic (the native word بوصلة is used only in explanatory copy).
- **Store name:** Kompas – safe to spend (NL: Kompas – vrij te besteden · AR: كومباس – المتاح للإنفاق).
- **Tagline:** Know what you can spend today. · Weet wat je vandaag kunt uitgeven. · اعرف كم تستطيع أن تنفق اليوم.
- **Promise:** Your data is stored on this phone, not on a server of Kompas. (shown on About, all languages; what goes to services the owner switches on is listed under Assistant)

## 2. Mark

- **Direction C "Dial" (chosen 2026-09-13):** ring, bright tick at north, needle inside. The tick echoes the pace-ruler tick used throughout the app.
- Variants: app icon (gradient tile, white mark, glow tick) · on dark (brand blue on ink) · on light (brand blue on paper) · mono (ink or white, for notification icon, favicon, print).
- Lockups: horizontal Latin (mark left of "Kompas") · horizontal Arabic (mark right of "كومباس") · stacked (splash, share card).
- Clear space = ring diameter. Minimum size: mark 16 px, lockup 96 px.
- Never mirror or rotate the needle; never recolour in category/status colours; no shadow on the mark itself.

### 2.1 The dial in the product (24 Sep 2026)
The mark is not only the app icon. Inside the app the same dial recurs: the hero ring on Today is a dial with a bezel, a north tick in the glow colour and a needle at today; every pace tick (budget rings, pace rulers, the day chart) is the logo's diamond needle; the active tab carries a small north index; a faint compass rose sits behind the hero. Use these marks as structure, never as decoration on their own, and never let a mark be the only carrier of a value.

## 3. Colour

| Name | Hex (light) | Hex (dark) | Use |
|---|---|---|---|
| Kompas Blue | #2557D6 | #7FA6FF | actions, links, active tab |
| Deep Blue | #173C9C | #3A6FE0 | gradient end, pressed |
| Heading gradient | #1E3F98 → #3A6FE0 | #1C3A8E → #3564D2 | hero card, FAB, app icon |
| Glow | #7FB0F0 | #9CC3FF | north tick, highlights |
| Soft Blue | #E6EDFF | #213258 | tinted backgrounds |
| Ink | #141C33 | #EEF2F9 | text |
| Paper | #F2F4FA | #0E1524 | app background |
| On track | #1E9A63 | #4CCB8E | status fine |
| Ahead of pace | #D98A00 | #F0B24A | status tight |
| Over | #DA3B34 | #F26B62 | status over |

Category hues are **blues only** (24 Sep 2026), light / dark: Groceries #1E3A8A / #A5B8FF · Eating out #2557D6 / #7FA6FF · Delivery #0284C7 / #38BDF8 · Coffee & snacks #4F46E5 / #A5A7FA · Transport #0E7490 / #67E8F9 · Clothing #3B82F6 / #60A5FA · Other #64748B / #94A3B8 · Housing #1E40AF / #7F9CF5 · Subscriptions #4338CA / #8B94F7 · Insurance #0369A1 / #7DD3FC · Savings #2563EB / #93C5FD · Provisions #075985 / #38A3E0. Income stays green, outstanding stays red; status green / amber / red is the only judgement colour.

Tints = 12–14 % of the base colour on the surface.

## 4. Typography

- Figures, screen titles, the wordmark and the verdict word: **Fraunces** 500 / 600 / 700 (optical size automatic). Everything else: **Manrope** 400 / 500 / 600 / 700.
- Arabic: **Noto Naskh Arabic** for titles and the wordmark, **Noto Sans Arabic** for UI; figures stay in Fraunces (Western digits).
- Tabular lining figures everywhere. Western digits in all languages; Dutch number format (€ 1.234,56).
- Arabic sizes +1–2 px against the Latin role; line-height 1.6 for Arabic paragraphs.
- Sentence case; no all-caps.
- Before 24 Sep 2026: IBM Plex Sans / IBM Plex Sans Arabic (see git history).

## 5. Languages

- English (default) · Dutch · Arabic. First launch follows the phone language if supported, else English.
- Arabic mirrors the layout (brand mark on the right, amounts left, chevrons flipped, pace ruler and time axes run right-to-left). Amounts, dates and IBANs stay LTR as isolated runs. The needle is never mirrored.

## 6. Voice

Calm, factual, on the owner's side. Numbers first, one sentence of context. No exclamation marks, praise, blame or apology. Errors say what happened and what to do.

| EN | NL | AR |
|---|---|---|
| Safe to spend | Vrij te besteden | المتاح للإنفاق |
| Payday | Salaris | الراتب |
| On track / Ahead / Over | Op schema / Voor op schema / Over | على المسار / متقدّم / تجاوز |
| Fits. / Tight. / Not now. | Past. / Krap. / Niet nu. | يناسب. / ضيّق. / ليس الآن. |
| Confirm | Bevestigen | تأكيد |

## 7. Sharing

Nothing personal in the brand or default data; bank-neutral button wording; a 1080 × 1080 share card (stacked lockup + tagline, never numbers); mono mark for notifications.

## Open decisions

All decided on 2026-09-13: mark C (dial) · store suffix "safe to spend" kept · Western digits 0–9 · full Arabic with RTL layout is in the prototype (v6).
