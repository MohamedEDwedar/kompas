# Kompas — Brand Guidelines

Source of truth for the Kompas identity. The prototype (`prototype/kompas.html`) and the Figma library derive from this file.

## 1. Name

- **Name:** Kompas. Dutch for compass; reads as "compass" in English; transliterated **كومباس** in Arabic (the native word بوصلة is used only in explanatory copy).
- **Store name:** Kompas – safe to spend (NL: Kompas – vrij te besteden · AR: كومباس – المتاح للإنفاق).
- **Tagline:** Know what you can spend today. · Weet wat je vandaag kunt uitgeven. · اعرف كم تستطيع أن تنفق اليوم.
- **Promise:** Your data stays on your phone. (shown on splash and About, all languages)

## 2. Mark

- **Direction C "Dial" (chosen 2026-09-13):** ring, bright tick at north, needle inside. The tick echoes the pace-ruler tick used throughout the app.
- Variants: app icon (gradient tile, white mark, glow tick) · on dark (brand blue on ink) · on light (brand blue on paper) · mono (ink or white, for notification icon, favicon, print).
- Lockups: horizontal Latin (mark left of "Kompas") · horizontal Arabic (mark right of "كومباس") · stacked (splash, share card).
- Clear space = ring diameter. Minimum size: mark 16 px, lockup 96 px.
- Never mirror or rotate the needle; never recolour in category/status colours; no shadow on the mark itself.

## 3. Colour

Identity refresh of 24 Sep 2026 (proposed, pending owner approval). The previous blue palette is kept in git history and in `kompas-ui-spec.md` before that date.

| Name | Hex (light) | Hex (dark) | Use |
|---|---|---|---|
| Kompas Plum | #4B2E83 | #B79CF0 | actions, links, active tab |
| Deep Plum | #2B1A52 | #6C4BCF | gradient end, pressed |
| Sky gradient | #2A1A4E → #5B3AA6 | #221540 → #4A2F8F | Today header, FAB, app icon |
| Amber glow | #F2A65A | #F2A65A | north tick, sky glow, highlights |
| Soft Plum | #EEE8F8 | #2A2050 | tinted backgrounds, pills |
| Ink | #1B1730 | #F3EFF9 | text |
| Cream | #F6F3EC | #120F1E | app background |
| On track | #1E8E5A | #4CCB8E | status fine |
| Ahead of pace | #D28A12 | #F0B24A | status tight |
| Over | #D0382E | #F26B62 | status over |

Category hues (light / dark): Groceries #1F8A5B / #4CCB8E · Eating out #D9663A / #F59A5C · Delivery #C8385C / #F27083 · Coffee & snacks #A5672A / #D9A066 · Transport #2F6FDE / #6AA6FF · Clothing #B83280 / #E879C7 · Other #6C7386 / #93A0BC · Housing #0E7C86 / #3FC2C2 · Subscriptions #4C5FD5 / #8E9AF5 · Insurance #1E9BB8 / #5BC4DC · Savings #9A7B1E / #D4B24C · Provisions #D98A00 / #F0B24A.

Tints = 12–14 % of the base colour on the surface. Three colour jobs, unchanged: brand, category, status.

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
