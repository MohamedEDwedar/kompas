# Sharing

Household sharing (plan S1) between Kompas phones, with no Kompas server. Spec: `docs/superpowers/specs/2026-09-27-sharing-design.md` (section 11 holds the 4 Oct changes); plans: `docs/superpowers/plans/2026-10-04-sharing-s1.md` and `2026-10-04-sharing-s2.md`. Code: `src/sharing/`; limits and carriers: `config/sharing.json`. Where the code and the plan differ, this page describes the code (for example the share tables are migration 0029, not 0027; the split and settle tables are 0030).

## What was and was not checked

- Built and tested against fakes and fixtures: merge, encryption, pairing, every adapter, the share file, the Drive and OneDrive carriers (documented response shapes, not recorded ones).
- **Not live-checked on any carrier.** Nothing has run across two real phones yet; the owner needs a second phone. The share-file open-with and share-sheet path, the Drive Picker and the OneDrive sharing link all wait for that.
- **Drive and OneDrive are disabled** (`enabled: false`, empty client ids) until the owner registers the Google and Microsoft apps (steps below). The **share file** is the default carrier and is two-way: a join request, the welcome and rotated keys travel in the same `.kompas` file as the changes, so a household can be made and kept without any account.
- **Plan S2 (shared costs, who owes whom, same-Wi-Fi sync) is built and tested against fakes, never run on two real phones.** The "Sync now nearby" exchange is built but hidden (`wifi.enabled` is false) until the owner's two-phone check (below). Budget splits do not exist.

## How it works

- **Household.** One random 32-byte key per household and key generation (SecureStore, `share.key.<n>`) and an X25519 key pair per member. Up to 6 members (`limits.maxMembers`), each with a name and a colour token. The keys never enter a backup.
- **Pairing.** The inviter shows a QR code (household id, public key, nonce, expiry after 600 s). The joiner scans it and answers through the carrier. Both phones show the same 6-digit code derived from both public keys. The household key is sealed to the joiner only after the owner confirms the code matches (over the share file the joiner sends the reply file first, because the inviter shows no digits until it is opened there); a wrong code cancels the pairing. Members, renames and removals travel as shared `member` records.
- **Change records.** Each local write to a shared type becomes one record per changed field: id, entity (type and share id), field, value, hybrid logical clock (wall time, counter, member id), author, key generation. Every write goes through one helper, `recordLocalChange`, called from each repo. Only fields in `SHAREABLE_FIELDS` (`src/sharing/shareable.ts`) are recorded; a field that names a local row, a bank or a mail (`iban`, `transactionId`, `sender`, ...) throws instead of leaking.
- **Merge** (`merge.ts`). Last writer wins per field by clock, ties by member id. A delete is a tombstone that beats every older edit; a re-add needs a newer clock. A ticked item stays ticked until someone unticks it later. Applying the same records in any order gives the same state. Records stamped more than 24 hours ahead of the receiving phone's clock are dropped (a skewed clock would win every later edit). Tombstones stay on every phone.
- **Batch format** (`batch.ts`). `KSH1`, a version byte, household id (16 bytes), key generation (u32), batch id (16), a random 24-byte nonce, then XChaCha20-Poly1305 over the deflated JSON records; the 41-byte header is the authenticated data. A wrong household, an unknown key generation, a bad tag or a bad frame is rejected and counted, never applied. Limits: 256 KiB of plain records per batch, 2000 records per sync, an 8 s budget.
- **Sync** (`sync.ts`, the `share` step of the orchestrator). Send: unconfirmed outbox records are packed into batches named `members/<member id>/<upload time>.kch`; an outbox row is deleted only after the carrier confirms. Receive: apply the newest unseen `snapshot-*.kch`, then every other member's files newer than the last one read. Offline, a 5xx or a rate limit leave everything queued; a refused token and a deleted folder show as problems on the Sharing screen.
- **Compaction.** When the last snapshot is 30 days old, the active member with the lowest member id writes a snapshot of the shared state (private rows skipped, tombstones kept), then removes older batches and snapshots, only after reading every listed batch. A member who was offline longer catches up from the snapshot.

## The share file

A `.kompas` file (MIME `application/x-kompas`) is a run of frames, each `u32 length | frame`. A frame is an encrypted batch or a small JSON entry (a pairing message, an invite, or the sender's member id). Send changes writes a sealed snapshot of the shared state plus any queued pairing messages and opens the share sheet. Opening a file stores its entries, applies its batches and offers Send changes back. The batches are encrypted, so the messenger carrying the file sees an opaque file; pairing messages hold only public keys and sealed keys. A file over 32 MiB is refused.

## What a record may contain

The allowlist in `shareable.ts`, per type:

- **Lists and items:** name, rhythm, dates, status, chosen plan, shopping day; item text, product name, quantity, unit, always, checked, sort. Never the stores of a list.
- **Wishes:** label, amount, category, link, dates, status. Never the linked bank transaction; "wait" and the decide-after date stay on the phone.
- **Purchases:** merchant, date, total, currency, category and item lines (name, quantity, line total). Never a bank row, IBAN, balance, receipt photo or mail. A purchase received from a member is stored with `origin = 'member'` and kept apart: every read that feeds spending, bank matching or store totals filters on `ownPurchases`.
- **Goals:** label, target, monthly contribution, deadline, manual balance, active. Never the savings account or the Buffer flag. (The plan's goal contributions were dropped: no contributions table exists.)
- **To-dos:** only to-dos the owner typed. A to-do made from a mail is never shared.
- A private row and a type that is switched off produce no record. Turning a type off stops sending; copies already on other phones stay until someone deletes them there. Logs never hold record contents or keys.

## Private, markers and deletions

- Each shareable item has a **Private** toggle; a private item never produces a record. Making an item private after it was shared sends nothing: the other phones keep their copy (a retraction would itself reveal the item). A list made from another one (the next period, Done, Use again) takes over the switch of the list and of each item, written with the row, before anything is recorded.
- Shared items show a small shared marker and who added or last changed them. Deleting a shared list or item records a tombstone, so it goes from the other phones too.
- The per-type switches (lists, wishes, purchases, goals, to-dos) default to off.
- **One list.** The switch on a list shares that list only: when lists were not shared yet, every other list, closed ones too, becomes Private first, and a list made by hand starts Private until its own switch goes on (`share.list.single`). It arrives on a phone where lists were never on, in the same way: none of that phone's own lists goes out. Turned off, the others keep their copy; turned on again, the list goes as it is now, with what was taken off it meanwhile. The switch in Settings is about all lists and ends sharing one by one; lists that became Private stay so.

## Shared costs, who owes whom, settling up (S2)

Code: `src/engine/split.ts` (the maths), `src/sharing/yourShare.ts` (your share of a fixed cost), `src/data/repos/myShare.ts` and `moneyShare.ts` (your share of everything else, for every page), `src/sharing/settle.ts` (balances), `src/sharing/settleUp.ts` and `src/data/repos/settleRows.ts` (settling up and the bank rows), `src/sharing/adapters/split.ts` and `settle.ts` (records); screens: Settings > Sharing > the balance screen, the share-split and share-settle sheets. Tables `share_splits` and `share_settlements` (migration 0030). Both record types are always on: they follow the household, not the per-type switches, and a Private split is never recorded.

- **Split modes.** Equal, by income, or custom percentages (finite, not negative, adding up to 100). Cents are divided by largest remainder, so shares always add up to the full amount; ties go to the payer first, then by member id. By income uses each member's own income, which a member enters only for themselves (it travels as `splitIncomeCents` on their member record, and a phone drops a record that sets someone else's).
- **What can be shared.** A bank payment, a receipt (also before its debit is there), a fixed cost and a shopping list, all through one switch (`src/sharing/shareTarget.ts`: `canShare` says when it is offered, `setShared` turns it on or off). Not: money in, a debit of a fixed cost (the cost has the switch), an own transfer, savings, cash, a provider's instalment, a settle-up, an estimate, a Private or a fully refunded purchase. A switch that is on is always there. Budgets cannot be split: there is no design for it and the spend side cannot be split honestly.
- **Your share.** What counts for you is what you paid, less what the others owe of it, and your part of what they paid: in Left to spend, the budgets, the day bars, the instalments and Money. A shared fixed cost counts at your share on its due day, whoever pays it; an order paid later at your part of each instalment. By shop, By product and the lists show whole amounts, and Due, "left after" and Outstanding what the bank takes. The readers count the bank's rows as before and add the corrections of one reader, on a statement they run already: a phone that shares nothing has the same figures from the same statements. The rules are in `docs/DECISIONS.md` (25 Dec 2026, Clarity C8).
- **A split is a window.** A shared fixed cost applies from `since` until `until` (a half-open range). If it already had an occurrence due before today, a money change (amount, payer, mode, percents, cadence, due day) ends the window today and opens a new one, and Stop sharing or deactivating the cost ends it too, so past periods and past debts never change. A split that never had a due occurrence is edited in place or removed without a trace.
- **A split purchase.** The split is frozen into shares when saved. A plain card debit can be split: Save creates an own purchase row linked to the bank row (nothing is created if you cancel). A debit linked to a receipt has the receipt's split and never one of its own. A payment that was shared by itself and belongs to a fixed cost stays shared: what the others have of it comes off that cost, in the period of the payment.
- **A later change is an entry of its own.** Made the same day and not yet sent, a purchase's split is edited in place or goes without a trace. After that it is never written again: money back, another division and "no longer shared" are each a `correction`, a split record with the day it was made and the amounts that changed (below zero for money back), so a period that is closed stays as both phones saw it. On the payer's phone their own side of money back counts with the credit, on its booking day and in the category it was filed under; when none came a month after the mail, what the others no longer owe is the payer's by then. The balance lists a purchase as it stands, with its corrections in it. A phone on a version without corrections refuses that record, takes the rest of the file, and gets it again with the next file once it is updated.
- **Somebody who had left** before the day of a purchase has no part of it: it falls back to the payer, in the balance and in the figures.
- **Balances are computed on read** from the splits and the settle-ups, never stored: a recurring shared cost becomes one entry per occurrence due from `since`. Two members see one number ("X owes you" or "you owe X"); with three or more the screen shows the net balance and one signed row per netted pair, and no Settle up button.
- **Settling up** (`src/sharing/settleUp.ts`). Only the member who received the money records it; the member who owes sees "Ask <name> to mark it settled". A phone drops a settle-up whose author is not its creditor. A credit that equals what a member owes is offered to the creditor; confirming it looks at the credit, records the settle-up and links the two in one step (a credit that something else stands for by then records nothing), and keeps the account it came from as that member's, on this phone only (`share.settle.payer.<member>`). From a known account another amount is offered too. An account that collects for many people (a payment request, a payment service) or that is a firm's is never kept, and a kept one holds only for the name it came with. Two members can pay from one account: a credit of exactly what each owes is offered for both while one of them has no account of their own. A payment of exactly what is owed from a known account can be recorded without asking, when it is the only one, no older than the debt, no other settle-up of that amount still looks for its credit and no other member without a known account owes the same; that waits for its line in the Inbox (`RECORDS_BY_ITSELF`), until then it is asked.
- **Taking a settle-up back.** Only the creditor can. The others get a tombstone, the balance is what it was, and that credit is refused for good (`share.settle.no.<transaction>`), also when it is read again after a reset. The account is forgotten when nothing else confirmed it, or when the app had recorded this one by itself.
- **The bank rows.** A linked row counts in no figure by its link; its category is left alone. The creditor's credit is the one of that amount within three days of the settle-up, from the member's own account first. The debtor's phone links its own debit when exactly one fits and it went to an account: booked from four days before to a day after, and not a receipt, a fixed cost, an instalment, cash, an own transfer or a shared payment. A card payment, or one of two that fit, is offered on its page; until then it counts as spending (too low, never too high). The step runs after a sync, an import and an opened file.
- **A payment every month is no income.** Detection leaves out what stands for a settle-up and what comes from, or goes to, an account confirmed as a member's. One that was in the plan before that (as income here, as a fixed cost on the other phone) is found by `paymentsInPlan`: `settlesUp` takes it out for good, `keepInPlan` leaves it and does not ask again (`share.settle.keep.<kind>:<key>`). Its credits are offered as a settle-up like any other, never recorded without asking.
- **A shared cost whose contract is over** stops being shared (`endExpiredSplits`): once a bill fell due after its last day and no debit came within the days one may be off, from that due day; a quarterly or yearly one those days after its last day already. Not while its debits go on, and not by a bank that is behind.
- **After a member leaves,** every occurrence is split among the members who were in the household on its due day (joined on or before it, not removed before it), so a member who leaves or joins moves no past entry and no past balance. A split whose payer left applies only to occurrences due before they left; later occurrences show the cost whole. A custom split whose percent-holder left keeps its percents for the occurrences before they left, and later ones scale the remaining members' percents up to 100 (largest remainder). The join day travels with the member record (`joinedAt`, fixed when they join) and the removal day is the removal's own clock, so every phone reads the same roster for a given day.
- **An occurrence counts the day after it falls due** (one rule, `behind` in `src/engine/split.ts`, used by the balance and by "has a past occurrence"). A rent due today is in the balance from tomorrow, and a same-day correction is still an edit in place.
- **Trust model.** Household members trust each other. A record is checked for consistency, not signed: its clock member must be its author, a split is made and edited only by its payer (and its payer never changes), a settle-up is written only by its creditor and never edited afterwards (a correction is the creditor deleting it and recording a new one), and only the author deletes either. A split or settle-up that names a member this phone has not heard of yet waits for the roster instead of being dropped. A malicious member who holds the household key can still forge a settle-up or a split in someone's name, as they could by lying about a transfer in person; signing records would close that and is a protocol change that has not been made.
- **The label is visible to the household.** A shared payment carries the shop only when something says that it is one: its receipt, a legal form in the name, the bank's own words for a card payment, an order of the owner, or the classifier being sure. Every other payment is "Payment", and so is any label that is or contains an IBAN. The category goes with it and follows when the payment is filed again; the lines of its receipt never do.
- **Bounds.** A day in a split or settle-up must be a real calendar day from 2000-01-01 to a year ahead, and the balance reads at most the last 120 months, so a crafted record cannot make the balance screen spin.

## Key rotation

Removing a member (or a member leaving) makes a new household key with the next generation, sealed to each remaining member's public key and delivered through the carrier (`pair-key-...`). Records after that use the new key; the removed member keeps what they already had and receives nothing new. A phone that is behind keeps a batch of a newer generation and reads it again once its key arrives. Older generations stay readable while their keys are held.

## After a restore, a reset or leaving

A backup never contains the household, the share tables or any key. After a restore, a reset or Leave household the phone has forgotten the household: shared rows keep their data but lose their share ids, and the owner joins again by scanning a new QR. A restored phone does not resume the old household.

A reset of one area keeps the household:

- **Reset plan** deletes the fixed costs, so it ends each split that hangs on one first, as deleting that cost does: what was due stays in the balance, nothing comes after it. A cost a partner pays goes on.
- **Reset transactions** clears the links from purchases and settle-ups to the deleted rows; the balance does not change. After an import a shared purchase takes the row again that has its amount, day and merchant key (`relinkSharedPurchases`); payments equal in all three are paired in the order they were made, and a row another purchase holds is never taken. A settle-up of any age is matched again (`settleStep`).
- **Reset receipts and Reset e-mail**: a purchase that was shared on its receipt stays shared on the debit that receipt was linked to; one that still waits for its debit is no longer shared, because nothing on this phone would show it. "Not pay later" is the other way round: the split waits on the receipt for the real debit. A pay-later order that is deleted, or a receipt without a debit, ends its split. A receipt and a debit that were shared apart and are joined later keep the older split.

The invite file carries the pairing nonce, so it is a bearer secret: send it only to the person being added, never to a group (the invite screen says so). A file opened through a link is never trusted: `app/share-open.tsx` takes its file only from the system's own intent (`app/+native-intent.tsx`), never from a URL query, and the `.kompas` intent filters are not BROWSABLE.

## Carriers

| Carrier | State | Needs |
|---|---|---|
| Share file | default, two-way, built; open-with and share sheet not live-checked | nothing from the owner; a new dev build (`docs/STATUS.md`) |
| Google Drive | built against fakes, disabled | owner registration and the two-account spike below |
| OneDrive | built against fakes, disabled | Entra app registration and the live check below |

Drive uses `drive.file` plus the Picker (a folder made by another install is reached by picking it); OneDrive uses `Files.ReadWrite`, not `Files.ReadWrite.AppFolder` (private to one user, cannot be shared). Both hold only encrypted `.kch` files. Reasons: `docs/DECISIONS.md` (4 Oct 2026).


## Google Drive: live set-up (owner-gated; `config/sharing.json` -> `drive.enabled` stays false until step 4 passes)

Owner prerequisites
1. Google Cloud project (the one behind `config/mail.json`'s client, or a new one): enable the Drive API and the Picker API.
2. OAuth client of type Android (package `nl.kompas.app`, the SHA-1 of the signing key). Consent screen: add the scope `https://www.googleapis.com/auth/drive.file` and the second household member as a test user (or publish). Redirect: `nl.kompas.app:/auth/share-callback`.
3. An API key (restricted to the Picker API and the app) and the project number as the Picker app id. Put `clientId`, `apiKey`, `appId` into the `drive` entry of `config/sharing.json`.
4. A second Google account and a second phone.

First live step: the two-account spike (before trusting `list`)
- Phone A signs in (`authorize('drive')`), creates a folder, shares it with B's e-mail, puts a file.
- Phone B signs in, opens the Picker (`pickAndUse()`), picks the folder, then `list('')`: it must show A's file. Also check the Picker's origin: `PickerHost` loads the page with base URL `https://localhost`; if the Picker refuses it, change the base URL to an origin allowed by the key.
- Then both put files; each must `list` and `get` the other's. Delete the folder on A: B's sync must report `folder-gone`.
- If B cannot see A's file, do NOT ship `list` on `files.list`: record it in `docs/DECISIONS.md` and rule with the owner.
- Replace `tests/fixtures/sharing/drive/drive-v3.json` (documented shapes) with recorded responses.
- The Picker host is mounted by `CarrierHosts` (app/_layout.tsx) as soon as `drive` is enabled; nothing to mount by hand.

## OneDrive carrier: first live step (owner)

The OneDrive carrier is built and tested against fakes and documented-shape fixtures (Microsoft Graph v1.0 docs, not recorded). It stays `enabled: false` in `config/sharing.json` until this is done.

1. Register an Entra app: supported account types "personal Microsoft accounts and work/school accounts", platform "Mobile and desktop" (public client, no secret), redirect URI `nl.kompas.app:/auth/share-callback` (the PKCE flow in `src/sharing/carriers/oauth.ts`).
2. Delegated permissions: `Files.ReadWrite`, `offline_access`, `User.Read`. Not `Files.ReadWrite.AppFolder` (private to one user, cannot be shared).
3. Put the application (client) id in the `onedrive` carrier entry of `config/sharing.json` (`clientId`) (separate from the mail-only `graph.clientId` in `config/mail.json`).
4. Live check with two Microsoft accounts: creator makes the folder and invites the second account; joiner opens the link; both put, list and get a batch. Confirm the path-addressing under `/shares/{id}/driveItem:/path:` works for the joiner (documented, not yet seen live).
5. Then set `enabled: true` on that entry.

## Same Wi-Fi: sync now nearby (built, disabled until the owner's check)

Two phones of one household on the same network can swap what the other lacks without a carrier. It is an action ("sync now nearby"), not a place to keep changes: the household's carrier stays the file, Drive or OneDrive. Details and limits: `docs/DECISIONS.md` (4 Oct 2026, same-Wi-Fi sync).

- Advertised: `_kompas._tcp` with one field, `h` (8 hex characters of the household id's SHA-256). Everything else is behind a challenge that only a holder of the current-generation household key can answer.
- Only changes the other phone has not applied travel, as the same encrypted batches the carriers use; the outbox is untouched.
- **Hidden in the app:** the "Sync now nearby" row on the Sharing screen shows only in demo or when `wifi.enabled` is true, so real use does not see it yet. Android permissions: INTERNET, ACCESS_WIFI_STATE, CHANGE_WIFI_MULTICAST_STATE, NEARBY_WIFI_DEVICES. iOS is not part of S2.
- **Owner check (two physical phones, a new dev build, same Wi-Fi):** Sharing on in both, edit on one, run the nearby sync, watch the other converge; a third phone without the household sees nothing. Then set `wifi.enabled` to true in `config/sharing.json`. Not done yet.
- Local Android build: `KOMPAS_NDK_PATH` must name a space-free copy of the NDK (see the decision entry).
