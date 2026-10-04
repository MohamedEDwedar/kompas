# Auto-record: no confirm step for receipts or the plan (owner decision, 4 Oct 2026)

Owner, 4 Oct 2026: "the receipts should [not] need confirm as they already come from the shops, email and scan" and "the extract plan also doesn't need confirmation: it should be extracted and recorded in the plan, and I can change or delete or add new in all recorded income, fixed monthly costs or contracts."

## Decisions
1. **Receipts** (store sources, mail, photo scan, manual) are stored as recorded (`status = 'confirmed'`) the moment they are read. There is no confirm step, "to confirm" count, review queue or `receipt_needs_review` alert anymore.
   - A validation problem (the sum does not match, one line is off, no items, an invalid date) does not block. It is kept on the receipt as a quiet note on Receipt detail ("the total and the lines differ by € 0,50"), with Edit right there.
   - After a scan the flow lands on the recorded receipt's detail (editable via the existing ItemEdit sheet), not on a confirm screen.
   - A migration moves every existing `parsed` / `needs_review` receipt to `confirmed` and drops open `receipt_needs_review` alerts.
2. **Plan extraction:** detected fixed costs (commitments), income sources and contracts are recorded straight into the plan (`confirmed = 1`) when detected, and count in the cycle at once. There is no "To confirm" card, confirm queue screen or "confirm all".
   - Every recorded item can be edited, deleted or added by hand: income, fixed monthly costs and contracts.
   - A deleted detected item is remembered (a dismissed tombstone keyed like the detector's dedupe key), so the detector never records it again. Adding the same thing by hand later still works.
   - A newly recorded item may raise one quiet, non-blocking Inbox line ("Added to your plan: Netflix € 13,99 per month") with a tap to the item. It is informative only and needs no action.
   - The migration confirms every existing unconfirmed, active detected row (and keeps the dismissed ones dismissed).
3. **Prototype first:**
   - remove the confirm affordances: the Plan and Today "To confirm" cards, the PlanConfirm screen (if it has no other use), the receipt review/confirm step and the confirm counts;
   - add the quiet receipt note and the "Added to your plan" Inbox line;
   - make sure every income, fixed-cost and contract screen shows Edit, Delete and Add;
   - update design/screens.json and routes.json (removed frames leave routes.json, and their references are deleted).
   NL and AR strings go at the anchors. The visual gate must be green on the new frames.

## Out of scope
Shopping-list item checking and price verdicts keep their own flows; mail sender confirmation for unknown senders stays (that is a privacy choice, not a data confirm).
