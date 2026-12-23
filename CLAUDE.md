# Kompas

Follow `AGENTS.md` for every UI task; it defines the source of truth (the prototype), the generated theme and string files, the hard rules and the change workflow. Its §6 (providers, adapters, data layering) and §7 (performance budgets) apply to every code change, not only UI.

Quick commands
- Rebuild the prototype: `python prototype/build.py`
- Regenerate design exports: `node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`. Icons and reference screenshots are separate steps: see `tools/design-sync/README.md`.
- Drift check (run before finishing any UI task): `node tools/design-sync/check-drift.mjs`
- Visual regression (preferred — Metro degrades under load, a static export doesn't): `npm run visual:static` (exports + serves `dist/` on :8090), then in another terminal `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts`. Dev server also works: `npm run web` (:8081), then point `KOMPAS_APP_URL` at that port.

New text is written in English in the prototype; its Dutch and Arabic go in the `NL` and `AR` dictionaries (the anchor lines in `prototype/parts/10-extra-i18n.html`, see `AGENTS.md` §3).

Never edit files under `theme/`, `i18n/` or `design/` by hand; they are generated. Never take design values from `kompas-build-spec.md` §12.2; it is superseded by `kompas-ui-spec.md` §1–§2.
