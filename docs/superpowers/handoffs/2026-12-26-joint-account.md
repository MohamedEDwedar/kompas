# Handoff: the joint account (P-13, part of Clarity C8)

Written 26 Dec 2026, when work on the app stopped. Design: `docs/superpowers/specs/2026-12-26-joint-account-design.md`; the section numbers below are its own. Decisions in short: `docs/DECISIONS.md`, "a joint account". Known limits: `docs/STATUS.md`.
Names and amounts are made up. "J" = the joint account, "the pot" = what is on it.

## In one minute

- Branch **`clarity-c8-joint`**, cut from `clarity-c8`. It has `clarity-c8` up to 7682ae91 and nothing after that; `main` is not merged in.
- An account can be marked as a joint one. Then nothing that is paid from it or put on it makes or settles a debt, and the plan keeps its costs and incomes apart. The sums of what each puts in, and of whether there is enough on it, are there too.
- **No page shows any of this, and no page can mark an account.** For who uses the app nothing has changed. Do not offer the mark before J-4, J-6, J-7 and J-8 are there: until then Left to spend would count the payments from the joint account as the owner's own.
- **The first step when work goes on is to merge `clarity-c8` into this branch** (below).

## Head and runs

Last commit with code: **c227cd03**. The commit of this file changes text only.

| Run (`design-drift.yml`) | Commit | Result |
|---|---|---|
| [51864327826](https://github.com/MohamedEDwedar/kompas/actions/runs/51864327826) | b7e4aaf9, J-3 | 7312 passed, 2 failed |
| [51865316567](https://github.com/MohamedEDwedar/kompas/actions/runs/51865316567) | 047ecc8d, the reader of the pot | 7324 passed, 2 failed |
| [51865871513](https://github.com/MohamedEDwedar/kompas/actions/runs/51865871513) | **c227cd03**, the last review's points on the sums | 7346 passed, 2 failed, speed 139 of 139, time zones 5 of 5 |

- **The 2 failures are the same in every run and are not of this work:** `syncState.test.ts` ("only a file of hers that names …", "two files of mine …"). `clarity-c8` had them when it was merged in at 7682ae91, and has fixed them since (its run 51860017398 no longer has them).
- **They stop the job before the drift check, so the drift check and the visual run have never run on these commits.** No design export, theme or text was touched. After the merge both have to run.
- Nothing was run on a phone, in an emulator, with real bank rows or on two real phones.

## First step: merge `clarity-c8`

1. Take the head of `clarity-c8` that its own handoff calls green (it was at 04ff8b1b when this was written, and its run was red).
2. Five files will conflict (tried against 04ff8b1b, without merging): `src/data/repos/moneyShare.ts`, `settleRows.ts` and `sharedCosts.ts`, `src/sharing/settle.ts` and `settleUp.ts`. Where they meet, `clarity-c8` leads, and the rule of the joint account stays behind its one seam, `src/sharing/debt.ts`. Look at `twinCosts.ts` (new there: one cost that two members share): it has to leave out what `onJoint` says.
3. The migration `0047_c8_joint_account` is made again, never by hand: on a throwaway branch, take the 0047 files and its entry in `meta/_journal.json` out, run `drizzle-kit generate --name c8_joint_account` on GitHub in a temporary workflow, take the files from its artifact, delete the branch. Its number changes if `main` has taken it.
4. When `main` comes in: `EARLY_DAYS` stands in this branch's `engine/due.ts` with `main`'s own text. Take `main`'s file. `loadJoint` can then use `main`'s `unbookedBills` for its passed bills.
5. The run has to be green to the end, drift check and visual run too.

## What is built

| Piece | What it does | Where |
|---|---|---|
| J-1 the mark | `accounts.joint_since` and `joint_until`. What was booked on the account before `joint_until` stays joint for good. A mistake (unmarked the same day, or "it never was one") leaves nothing. Count: off, unless a salary is seen on it and no regular income elsewhere. Whether to ask, and "We don't have one" | `repos/joint.ts`, `repos/jointRows.ts` |
| J-2 no debts | No Shared switch, no settle-up, no question about "Sara's payment". A shared cost that J starts to pay ends with that bill. What was shared or settled before the mark is counted, taken back or left as it is | `sharing/debt.ts`, `sharing/joint.ts`, `repos/sharedCosts.ts`, `split.ts`, `settleRows.ts` |
| J-3 the plan | One firm that both kinds of account pay is two costs; a cost moves with its history when the other account takes it over; what was found before the mark is told apart. An income on J is not the main one while J does not count | `engine/jointCost.ts`, `repos/jointPlan.ts`, `repos/jointMain.ts`, `planWrite.ts`, `transactions.ts` |
| Rule 2 | What one person puts on J counts for the month it is for, once. The hard months of section 8 are its tests, with 400 random runs | `engine/putIn.ts` |
| J-5 the pot | Enough until we put in again, or short, and whether the bell rings; from the bank's rows in one statement | `engine/joint.ts`, `repos/jointPot.ts`, `lib/bankDays.ts` |

All of the last review's points on the code are in: E-1 and E-2 (more than the agreed amount, ten days early; another due day), and the Minors E-3 to E-8. E-9, A-1 and A-2 are accepted and stand in `docs/STATUS.md`.

## What is left, in this order

**1. The rest of J-3** (small, with the first page). After the mark, and after it goes off, the detector has to look at all rows once: `detectRecurringCandidates(db, now)` without ids. The switch "Paid from the joint account" on a cost or an income writes `onJoint` through `saveCommitment` / `saveIncome`; both take it already.

**2. J-4: my own figures without J.** Waits for C7 in `main`.
- With Count off, `loadCycleInputs` and `loadCycleInputsMany`, `dailySpend`, `savingsMoved(Many)`, orders paid from J and the Buffer's first target leave out the rows, costs and incomes of J. With Count on they stay as today.
- What I put on it takes their place: `putIn` and `countedIn`. The reader has to leave out transfers from and to savings, and money that comes from J to me every month: that is income (pocket money), and then never also "taken out".
- The amount from the sheet becomes a fixed cost "Joint account" of the category Own transfer, so that Money has it in neither In nor Out. Its terms are `{ from, cents, dueDay }`: a higher amount and another day from the next due day on, a lower one from this month on.
- Ruling: `SAVINGS_IBAN` (`engineInputs.ts` in `main`) needs "and not joint", or what I put on J is "Saved". In C7 `loadAffordFacts` (`movedCents`) and `looseDebits` need the same; its check of the Buffer takes **half** of a joint savings account.
- Questions that come with it: "Nothing was put in this month. Leave it at that?", five days after the days of that month (`skipped` in `putIn`); after two months of less, "You put in € 500. Change the amount?" (M-6).
- No statement more for a phone without a joint account.

**3. The rest of J-5.** Give `loadJoint` the amount that I typed (`terms` of "me"). The alert, once for a day and an amount: only when `rings`; anything else that is short is a line. Who is who: `names` has the name at the bank, the page needs the member.

**4. J-6: Money.** What J paid is Shared; "Put on the joint account" is a line of its own, outside In and Out (D-10, the table in section 2); the rows of a joint savings account count nowhere.

**5. J-8: the fingerprint.** scrypt of the IBAN with the household's id as salt (N = 2^15, r = 8, p = 1), 16 bytes, once per account; `@noble/hashes` is in the app. In `share_members.joint_json`, only from its own member. With it the other phone knows of the mark, asks "Sara has this as a joint account. Is it one here too?", and finds its own transfers to it (D-6). Do not leave this one out of a first release: without it one of the two who forgets the mark can make a debt that is none.

**6. J-7: the pages,** after `clarity-c8`'s Task 14, on the same screens. Prototype first, texts in three languages (sections 6 and 11 have them), about 12 frames. The page has to ask whenever there is something to ask, not once: after each sync, import and opened file `beforeJoint`, answered by `takeBackBefore` or `leaveBefore`; before "Take them back?" comes "Was it a joint account then already?" (M-7, M-8). When the mark goes off on a later day than it was set: "Was it never a joint account?" (`setJoint`, `never`); No is the default. In Arabic it asks "Was it marked by mistake?", for a yes or a no to a negative question is not clear there.

**7. J-10: "Only for me".** Nothing of it is in the code. Section 11 is reviewed: P-1 to P-12 stand in it, each with a test row, and with that it may be built. Where somebody wants it otherwise, the text goes back to a reviewer first.
- The first red tests are the three cases in which a payment was lost: two equal pairs of shoes on one day (P-1), a third member with another joint account (P-2), "herself" said after my money was back (P-3).
- Then random runs: files in any order, twice, late, never, one member on an older version. They check two things: no debt ever arises, and no payment leaves both phones' figures.
- Its tables come into the migration of J-1. It needs J-4 and J-8.
- Found while reading for it:
  - `share_links` has one row per type and local id, so words and backs of one record type need one local table with a `kind`, or two types. The id is worked out: write the link before `recordLocalChange`.
  - `vetMemberRecords` refuses every field of a known member but the name, the colour and the income: `joint` has to be let through there, and from its own member only.
  - Write that field where a file or a sync is made (beside `followPayments` in `sharing/sync.ts` and `carriers/file/index.ts`), not in `settleStep`: else something always waits and the SyncLine says so.
  - A back that is taken away before this phone has it cannot be checked for who took it away.
  - `putIn` works out by itself what went back. For P-4 it gets the pairs that hold and those that were refused, and the entries of step 7, and only proposes the rest.

**8. J-9: proof.** Every row of sections 2, 3, 8 and 11 on two phones, speed, `webSqlite.test.ts`, an emulator, `docs/sharing.md`.

## Decided, and not to be asked again

- **The owner, on how it is used:** both partners put an amount on the joint account each month. So that is the main case and the default; the others go by the Count switch.
- **The owner, on something that one of them buys only for themselves from it:** it is shown on both phones as money that has to go back, until it is back. It is no debt between the partners.
- What is paid from J is nobody's debt. Less put in than agreed is shown ("Sara € 500 of € 700") and not owed.
- Too low rather than too high, wherever something is not known.
- The first month that counts is the first due day after the mark, or an earlier one that something was put in for, whichever comes first.
- Shoes marked after their period was closed count on the day they are marked.
- This month's pace leaves out its largest payment when that is over half a usual month.
- What came early for the next month is not in "left until the 25th".
- The pot does not go by Due's sums: those run from today and know no transfer that is late.

## Known, and left as it is

In `docs/STATUS.md`: what counts too low (a small first deposit; less than what a month misses, more than seven days early), the partner's closed period after "Take them back", and an account that is marked again long after. The speed test "2 000 shared purchases" fails now and then, on `clarity-c8` too, without this work.
