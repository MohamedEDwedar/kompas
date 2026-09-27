# Phase 3 acceptance — safe-to-spend by hand

Status: **pending** — to be filled on the owner's phone with real data (not demo).

## How
1. Import at least three months of CAMT (Settings → Importeren) and confirm the salary and fixed costs
   (Plan → Te bevestigen). Open the app once after the payday so the previous cycle closes.
2. Settings → Diagnose → **Kopieer periodecijfers**. Paste the JSON below.
3. From the bank app, for the same cycle (`cycle.start` – `cycle.end`): the confirmed income, the confirmed
   fixed costs due this cycle, the potjes (monthly set-aside), the savings target and the variable spend.
4. Compute by hand: income − fixed due − potjes − savings − variable spend = safe-to-spend; ÷ days left
   (today counted) = per day. Both must match the JSON to the cent. A mismatch is a bug in
   `loadCycleInputs` (usually a fixed cost linked twice or a category with the wrong kind) — never fixed by
   bending the engine to the app.

## Figures from the app
```json
(paste here)
```

## Hand calculation
| Line | Cents |
|---|---|
| Income expected | |
| Fixed costs due | |
| Potjes | |
| Savings target | |
| Variable spend | |
| **Safe to spend** | |
| Days left | |
| **Per day** | |

## Insights check
- Nibud reference beside actuals for Boodschappen, Uit eten, Vervoer, Kleding: _pending_
- Top 5 leaks with sparklines from ≥ 2 closed cycles: _pending_
- `cycles` has a closed row with `summary_json` after the first payday: _pending_
