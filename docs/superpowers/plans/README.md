# Kompas implementation plans

Spec: `docs/superpowers/specs/2026-09-17-kompas-app-design.md`. Owner decisions: `docs/DECISIONS.md` (all 19 opens closed on 2026-09-17; no plan asks the owner a design question). Every plan assumes the ones before it are complete and that `AGENTS.md` is followed. Run each plan with `docs/agent-kickoff-prompt.md` and the superpowers `subagent-driven-development` or `executing-plans` skill.

| Order | Plan | Builds | Done when |
|---|---|---|---|
| 1 | `2026-09-17-kompas-stage-0-scaffold.md` | Expo project, i18n/theme runtime, Drizzle schema, demo mode, engine core, route stubs, visual-test wiring, APK | Web demo route renders in RTL; 183 visual tests execute; APK installs |
| 2 | `2026-09-17-kompas-stage-d1-today-transactions-scan.md` | 20 screens + most components | 20 ids `done`, visual green |
| 3 | `2026-09-17-kompas-stage-d2-plan-insights.md` | 24 screens, charts | 44 ids `done` |
| 4 | `2026-09-17-kompas-stage-d3-settings.md` | 17 Settings screens | 61 ids `done`, drift clean |
| 5 | `2026-09-17-kompas-phase-1-import-categorise-backup.md` | CAMT import, categorisation, LLM adapter, backup export | Phone spec §17 Phase 1 |
| 6 | `2026-09-17-kompas-phase-2-recurring-plan-inputs.md` | Recurring detection, plan CRUD, Buffer, calendar | Phase 2 |
| 7 | `2026-09-17-kompas-phase-3-budget-engine-today-insights.md` | Engine hardening, cycle close, Nibud, leaks, category analytics | Phase 3 |
| 8 | `2026-09-17-kompas-phase-4-receipts-items-liabilities-backup.md` | Vision receipts, item taxonomy, liabilities, auto backup | Phase 4 |
| 9 | `2026-09-17-kompas-phase-5-enable-banking-multibank.md` | Enable Banking, SyncOrchestrator, multi-bank | Phase 5 |
| 10 | `2026-09-17-kompas-phase-6a-alerts-notifications.md` | Alert rules, local notifications, inbox, contracts | Phase 6 (part) |
| 11 | `2026-09-17-kompas-phase-6b-behavioural-loop.md` | Pre-purchase check, payday save, wishlist, weekly review, cash | Phase 6 (part) |
| 12 | `2026-09-17-kompas-phase-6c-klarna-mail.md` | Liability sources, Gmail/Graph mail integration | Phase 6 (part) |
| 13 | `2026-09-17-kompas-phase-7-store-receipt-sources.md` | Lidl Plus, AH clients, source registry | Phase 7 |
| 14 | `2026-09-17-kompas-phase-8-chat-plan-health-whatif.md` | Chat tools, plan generator, health, what-if, narration | Phase 8 |
| 15 | `2026-09-17-kompas-phase-9-jumbo-basket-background.md` | Jumbo, basket comparison, background fetch (optional) | Phase 9 |
| 16 | `2026-09-17-kompas-phase-10-ios.md` | iOS build, TestFlight, §28.3 checklist | Phase 10 |

Rules that hold across all plans: the visual test stays green after every phase; design changes go prototype → UI spec → Figma → code; `theme/`, `i18n/`, `design/` are generated; `routes.json` entries are never deleted.
