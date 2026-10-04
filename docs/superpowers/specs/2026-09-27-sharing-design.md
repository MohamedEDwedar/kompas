# Household sharing — serverless, end-to-end encrypted — design

Date: 27 Sep 2026 · Status: approved in chat · Owner request of 27 Sep

## 1. Intent
The owner wants to share Kompas data with his wife — and families and couples in general — **while the app keeps
running only on the phones, with no Kompas server**. Sharing is selective and under the owner's control:
shopping lists, wishes, purchases, savings goals and to-dos first; shared costs with a split next.

Success: two (or more) phones in one household see the same shared lists, wishes, purchases, goals and to-dos,
each marked with who added or changed it; nothing marked private or not chosen for sharing ever leaves a phone;
Google/Microsoft (when used as the carrier) only ever hold unreadable files.

### Decisions taken with the owner (27 Sep)
| Question | Answer |
|---|---|
| Server | None. Phones exchange encrypted change records through carriers the household already has. |
| Carriers | All three: a shared cloud folder (Google Drive or OneDrive), a share file (any messenger/AirDrop), and same-Wi-Fi direct sync. |
| Cloud providers | Google Drive and OneDrive. |
| Control | Per data type on/off, plus a per-item Private toggle; per-item attribution. |
| Decomposition | Plan S1: household, pairing, sync core, cloud folder + share file, shared lists/wishes/purchases/goals/to-dos. Plan S2: same-Wi-Fi sync and the household split (shared costs, your share, who owes whom). |

Standing rules: English-first copy with Dutch and Arabic, light/dark, prototype first; no hex outside `theme/`;
keys only in SecureStore; tests first.

## 2. Household and pairing
- Settings → **Sharing** → *Create household*: the phone generates a random 32-byte **household key** (K_h) and an
  X25519 **member key pair**; the household has an id (random 16 bytes) and a name.
- *Add member*: the inviter shows a **QR code** `{ householdId, inviterPublicKey, nonce, expiresAt (10 min) }`. The
  joiner scans it (expo-camera barcode scanning), generates its member key pair and sends its public key back over
  the pairing carrier (below); both compute an X25519 shared secret, derive a pairing key (HKDF-SHA256), and the
  inviter sends K_h encrypted under it. Both phones show the same **6-digit confirmation code** derived from both
  public keys; the owner confirms it matches, otherwise pairing is cancelled.
- Pairing carrier: the same channel as sync (the shared folder, a share file, or the same Wi-Fi in S2); the QR only
  bootstraps it.
- Members: up to 6, each with a display name and a colour token; the member list is itself a shared record.
- *Remove member* / *Leave household*: a new K_h is generated and distributed to the remaining members (encrypted to
  each member's public key); records after the rotation use the new key; the removed member keeps what they already
  had but receives nothing new.
- Keys (K_h per generation, the member private key) live only in SecureStore; backups do not contain them; after a
  restore the phone re-joins by scanning a QR again.

## 3. What is shared
- Per-type switches (default off, owner turns them on): shopping lists (lists, items, ticks), wishes, purchases
  (store, date, amount, category and item lines — never bank rows, IBANs, balances or mail), savings goals (goal and
  contributions), to-dos (Te doen items without the mail link). The household split types come in S2.
- A per-item **Private** toggle (🔒) on shareable items; a private item never produces a change record.
- Each shared item shows its author and last editor: "added by Sara · 10:24".
- Turning a type off stops sending; items already shared stay on the other phones until deleted there.

## 4. Sync core
- **Change record**: `{ id (uuid), entity (type + uuid), field, value (JSON), hlc, author (member id), keyGen }`.
  Shared entities get a stable `share_id` (uuid) next to their local id.
- **Clock**: a hybrid logical clock (wall time + counter + member id) orders records.
- **Merge**: last-writer-wins per field by hlc; list items and wish/goal collections as add/remove sets with
  tombstones (a delete wins over older edits; a re-add after a delete needs a newer hlc); a ticked item stays ticked
  unless someone unticks it later. Applying the same records in any order gives the same state (tested).
- **Encryption**: each batch of records is serialized, compressed, and encrypted with XChaCha20-Poly1305
  (`@noble/ciphers`) under K_h (24-byte random nonce); the header carries format version, household id and key
  generation. Tampered or wrong-key batches are dropped and logged.
- **Local log**: `share_outbox` (records not yet carried), `share_inbox_seen` (batch ids applied), `share_state`
  (per member: the highest hlc applied).
- **Mapping**: `share_links (entity_type, local_id, share_id)` and an adapter per data type that turns local writes
  into records and records into local writes (without echoing them back).

## 5. Carriers
1. **Cloud folder** (Google Drive or OneDrive):
   - The household creator picks the provider, Kompas creates folder "Kompas household" and shares it with the
     members' e-mail addresses (Drive: `drive.file` scope — only files Kompas created or the user picked; OneDrive:
     `Files.ReadWrite.AppFolder` + a shared folder). A joiner picks the shared folder once.
   - Each phone writes `members/<memberId>/<hlc>.kch` batches and reads other members' new files at every sync
     (the orchestrator's `share` step) and on opening Sharing; files older than 30 days are compacted into a
     `snapshot-<hlc>.kch` by the member who created the household (or the next member when unavailable).
2. **Share file**: *Send changes* writes one `.kompas` file with all records the recipients have not confirmed
   seeing, and opens the system share sheet (expo-sharing); opening a `.kompas` file (intent filter / document
   picker) applies it and offers *Send changes back*.
3. **Same Wi-Fi** (plan S2): discovery over mDNS on the local network (`_kompas._tcp`, household id hashed in the
   TXT record), a TLS-less but encrypted exchange of missing batches under K_h, only between paired members.

## 6. Screens (prototype first)
- **Settings → Sharing** (`/settings/sharing`): household name; members (avatar colour, name, last seen); carrier
  and last sync ("Google Drive · 2 min ago"); per-type switches; *Add member*, *Send changes*, *Leave household*.
- **Pairing**: `sh-share-invite` (QR + 6-digit code + expiry), `sh-share-join` (camera scanner + code confirm),
  `sh-share-carrier` (pick Google Drive / OneDrive / share file only).
- **Shared markers** on lists, wishes, purchases, goals and to-dos: a small shared icon and "by <name>"; the
  Private toggle in their detail sheets.
- Side panel: a "Household" entry under Overview (→ `/settings/sharing`).
- Demo: a two-member household ("You", "Sara") with shared list items and wishes.

## 7. Household split (plan S2)
- Fixed costs and budgets can be marked **shared** with a split: 50/50, by income (from each member's shared
  "income for splitting" figure), or custom percentages.
- "Your share" appears in Today (safe-to-spend uses your share of shared costs) and Plan.
- **Who owes whom**: shared purchases paid by one member add to a running balance; *Settle up* records a transfer
  (and matches the bank payment when it arrives).
- Reverses decision #4 (no shared costs) for households only; single users see no change.

## 8. Safety
End-to-end encryption; carriers see only opaque files; a wrong/old key or tampered batch is rejected; pairing needs
physical QR + a matching 6-digit code; private items and non-shared types never produce records; no bank data,
IBANs, balances or mail content are ever part of a record; logs never contain record contents.

## 9. Testing
Merge rules (order-independence, ties by member id, tombstones, re-add, key rotation); the record adapters per type;
encryption round-trip and tamper rejection; pairing (matching and wrong codes, expired QR); each carrier against
fakes (Drive and OneDrive APIs, share file round-trip, mDNS/exchange in S2); private items never leaving; split
arithmetic (S2); screens in English, Dutch and Arabic, light and dark.

## 10. Out of scope
A Kompas server; sharing bank accounts or balances; web access; more than 6 members.

## 11. Changes 4 Oct 2026

Owner on autopilot; the controller ruled after a premise audit of this spec and its plans against the code of 4 Oct.
The rest of this spec stands; where a section above says otherwise, this section wins. The plans are
`docs/superpowers/plans/2026-10-04-sharing-s1.md` and `2026-10-04-sharing-s2.md` (they replace those of 27 Sep).

- **Carriers (R4).** S1's first carrier is the encrypted **share file** (Android share sheet and open-with; no
  accounts). Verified in Google's Drive authorization guide: `drive.file` covers only files the app created or the user
  opened with the app (Picker, app file picker, Open with), so a Drive folder created by another install needs the
  Picker flow. Drive and OneDrive stay in S1 as the last two tasks behind the same `Carrier` interface: Drive uses the
  Picker (the web Picker in a WebView) to grant the shared folder; OneDrive uses `Files.ReadWrite` (not
  `Files.ReadWrite.AppFolder`, which is private to the user and cannot be shared). §5.1's "`drive.file` ... a joiner
  picks the shared folder once" is therefore the Picker step, and §5.1's "`Files.ReadWrite.AppFolder` + a shared
  folder" is replaced by `Files.ReadWrite` plus a sharing link. Both are owner-gated for the live check (OAuth consent
  and Drive API enablement; Entra app registration, `graph.clientId` is empty today) and are built against fakes. The
  Wi-Fi carrier stays in S2; its first task checks that a maintained native module fits RN 0.86 / Expo 57, and ships
  only the interface plus a ruling when none does.
- **Decision #4 superseded (R5).** Decision 4 of 17 Sep ("shared household costs: none") is superseded by this spec's
  split (§7). S2 Task 2 adds the dated entry to `docs/DECISIONS.md`. Single users see no change.
- **Data model (R6).**
  - Shared types are shopping lists and items, wishes, purchases, savings goals and **owner-typed** to-dos.
  - `goalContribution` is dropped: no contributions table exists. A goal shares its row and amounts only (label,
    target, deadline, monthly contribution, manual balance); `savings_account_id` never leaves the phone.
  - Mail-derived to-dos are never shared (mail content stays on the phone). `tasks` is mail-only today
    (`source` is `'mail'`, `sender` is not null), so S1 adds owner-typed to-dos (`source 'manual'`) before the task
    adapter.
  - A received purchase is stored with `origin = 'member'` and is excluded from the receiver's bank matching and
    spending totals unless the split (S2) says otherwise. Its category travels as the category key.
  - There is no central write layer, so one small `recordLocalChange()` helper is added and called from each shared
    type's repo write functions (one place per repo), with a test per repo.
- **Migrations (R7).** Table-adding tasks are serialised: shopping T1 (0025) then sharing S1 T3 then S2 T2.
- **English first (R8).** All copy is English in the prototype with NL and AR in the dictionaries; hooks register in
  `src/hooks/queryKeys.ts`; sheets in `overlay.ts` and `SHEETS`; demo rows in `seed.ts` `ORDER` and `reset.ts`.
