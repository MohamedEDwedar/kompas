# Kompas — kickoff prompt for an implementation session

Paste the block below at the start of any session with a coding agent (Claude Code, Codex, Copilot, Cursor). Replace the last line with the screens or feature you want built.

Status (Stage D3 exit): all 62 screens are implemented; new work is feature phases.

---

You are implementing the Kompas app in this repository. Before doing anything, read `AGENTS.md` and follow it exactly.

Sources of truth, in order: `prototype/kompas.html` (the approved design of every screen, in English, Dutch and Arabic, light and dark), `kompas-ui-spec.md` v2, `docs/brand-guidelines.md`, then `kompas-build-spec.md` for architecture (its §12.2 design guide is superseded; take no colours or fonts from it).

Rules you must not break:
1. Colours, spacing, radii and type come only from `theme/tokens.ts`. No hex, rgb or pixel values typed by hand.
2. Every user-facing string comes from `i18n/<lang>.json` by its id; composed sentences use `i18n/patterns.json`. No inline text. All three languages always; Arabic is right-to-left, amounts and dates stay left-to-right in Dutch format.
3. One code component per prototype component, named by its `data-component` value. Screens compose components; they never restyle them.
4. Screens are named by prototype id. Each id has an entry in `tools/design-sync/tests/routes.json` with its route and a status. Implement the listed route, make it accept `?lang=en|nl|ar` and `?demo=1` (the demo dataset from UI spec §11.2), and set the status to `done` only when the screen matches its reference image in `design/reference/<lang>/<id>.png`. Never delete an entry.
5. Before you finish, run `node tools/design-sync/check-drift.mjs` and, if the app runs, the visual test `npx playwright test -c tools/design-sync/playwright.config.ts`. Fix red results; do not lower thresholds or edit references.
6. If you believe the design must change, stop and say so. Design changes go prototype → UI spec → Figma → code, never code first. Do not edit `theme/`, `i18n/` or `design/` by hand; they are generated.

Working method for each screen: open `design/screens.json` to find the id, look at its reference images and the matching §5.x in `kompas-ui-spec.md`, list the components it uses, reuse or create those first, then build the screen, then map and mark the route, then run the checks. Report what you built by screen id and paste the drift-check output.

Task: implement the following screens (by id) and mark them done: ...

---

## Variants

**Design change session** (prototype first):
> Follow `AGENTS.md`. This is a design change, not implementation. Edit `prototype/parts/*.html`, run `python prototype/build.py`, update the matching section of `kompas-ui-spec.md`, add any new Dutch strings with English and Arabic entries (parts 9/10 and 8/10), then run `node tools/design-sync/extract.mjs`, regenerate references (`tools/design-sync/README.md`), `gen-theme.mjs`, `gen-strings.mjs`, and `check-drift.mjs`. Do not touch app code. Change: ...

**Review session**:
> Follow `AGENTS.md`. Review the open pull request against the prototype: for each screen id it touches, compare the implementation with `design/reference/<lang>/<id>.png` in all three languages, check tokens and string ids are used, run `node tools/design-sync/check-drift.mjs`, and list deviations by screen id with the spec section that defines the correct behaviour. Do not fix; report.
