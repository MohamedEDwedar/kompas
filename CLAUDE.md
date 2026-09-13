# Kompas

Follow `AGENTS.md` for every UI task; it defines the source of truth (the prototype), the generated theme and string files, the hard rules and the change workflow.

Quick commands
- Rebuild the prototype: `python prototype/build.py`
- Regenerate design exports: `node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`
- Drift check (run before finishing any UI task): `node tools/design-sync/check-drift.mjs`
- Visual regression: `KOMPAS_APP_URL=http://localhost:8081 npx playwright test -c tools/design-sync/playwright.config.ts`

Never edit files under `theme/`, `i18n/` or `design/` by hand; they are generated. Never take design values from `kompas-build-spec.md` §12.2; it is superseded by `kompas-ui-spec.md` §1–§2.
