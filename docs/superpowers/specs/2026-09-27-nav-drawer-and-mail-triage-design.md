# Side navigation, mail triage with TypeSafe Jev, and "Te doen" — design

Date: 27 Sep 2026 · Status: approved in chat, awaiting written-spec review · Owner request of 27 Sep

## 1. Intent

The owner wants two things, one feeding the other:

1. **A side navigation panel.** Kompas keeps gaining features; the four-tab bottom bar has no room for them.
   Every feature must be reachable in two taps, and adding the next feature must be cheap.
2. **Mail triage with a fast classifier.** TypeSafe's Jev ("System One" model — a typed classifier, not a chat
   model) checks each new e-mail for three things: is it about a **payment**, is it an **appointment**, and
   does it **need action** from the owner (book, reschedule, reply, pay, an important task today). Appointments
   and action items land on a new **"Te doen"** (to-do) screen reached from the side panel.

Success: the owner opens Te doen and sees, grouped by urgency, the appointments and actions buried in their
mailbox — with date, time and place where the mail has them — gets a notification for the urgent ones, and
ticks them off. Payment mail keeps flowing into purchases as today, with Jev as the classifier.

### Decisions taken with the owner (27 Sep)

| Question | Answer |
|---|---|
| Which mail does Jev check? | All new mail; newsletters and marketing are dropped by rules first. |
| Where do appointments and actions show? | A new "Te doen" screen (from the side nav); urgent ones also notify and get an Inbox message. |
| Side nav shape | A drawer from the start edge; the bottom bar stays. |
| Date, time, place of an appointment | Read out by the AI model already set up in Settings → AI, only for mail Jev flags. |
| Talking to Jev | A small client of our own over `fetch`; no SDK. |

### Standing rules (AGENTS.md, CLAUDE.md, owner)

- Prototype first → UI spec → regenerate design exports → code. No hex outside `theme/`; no inline
  user-facing text; `theme/`, `i18n/`, `design/` are generated.
- Every screen and state in **light and dark**, and in **Dutch, English and Arabic** (RTL mirrored).
- API keys only in the OS keystore; never in settings, logs or backups.

## 2. Side navigation (drawer)

### 2.1 Look (prototype first)

- A **menu button** (☰ icon, 44 × 44 touch target, label "Menu") at the start of the header on the four tab
  screens: Vandaag, Transacties, Plan, Inzicht. Pushed screens keep their back button and get no menu button.
- Tapping it opens a **panel from the start edge** (left in NL/EN, right in AR): width `min(300px, 84%)`,
  full height, `sheet` background, the sheet shadow; a scrim in the existing sheet scrim token covers the rest.
  Motion uses the existing sheet duration token.
- **Panel content**, top to bottom:
  - Kompas mark + wordmark.
  - Group **Geld**: Vandaag, Transacties, Plan, Inzicht.
  - Group **Te doen & berichten**: Te doen (open-item count badge), Inbox (unread count badge).
  - Group **Hulpmiddelen**: Chat, Bonnen, Aankopen, Scannen.
  - Footer row: Instellingen.
  - Each row: 48 px, icon + label, `brand-soft` background and `brand` text on the current screen.
- New prototype frame **Menu** (light, dark, AR) in `prototype/parts`, and the menu button on the four tab frames.

### 2.2 Behaviour

- One registry, `src/navigation/features.ts`: `{ key, route, icon, labelId, group, badge? }[]`. The drawer
  renders from it; adding a feature is one entry. A test asserts every `route` exists under `app/`.
- Closes on: choosing a row (navigate, then close), tapping the scrim, Android back, and a route change.
- The drawer lives in the overlay store (`useOverlay`), like sheets: one instance at the root, above the tabs.
- Accessibility: the panel is a modal region; focus moves to its first row on open and back to the menu button
  on close; each row has `accessibilityRole="link"` and `accessibilityState.selected` on the current screen.
- Demo mode shows the same drawer, with the demo counts.

## 3. TypeSafe Jev client

### 3.1 What we know of the API (to be verified — see §3.4)

- One endpoint: `POST https://api.typesafe.ai/v1/systemone`, headers `Authorization: Bearer <key>`,
  `Content-Type: application/json`.
- Body: `state` (the input), `model`, and a map `questions` whose keys we name; answers come back under the
  same keys. Questions run in parallel and in isolation against the same state.
- **Choice**: named options with descriptions (up to 255); the answer carries the chosen option, a probability
  per option (summing to 1), and a `confidence` 0–1.
- **Score**: an ordered rubric of 2–10 levels; the answer carries a position on it and a `confidence` 0–1.
- TypeSafe's confidence guide: act automatically above one threshold, ask the user in the middle band, route to
  a person or another system below.

### 3.2 Module

- `src/integrations/typesafe/client.ts`:
  `systemOne(key: string, req: SystemOneRequest, f = fetch): Promise<SystemOneAnswers>` — zod-validated
  response; 10 s timeout; 401 → `TypeSafeAuthError`, 429 → `TypeSafeRateLimited`, other non-2xx → error with
  the status.
- Key in SecureStore under `llm.key.typesafe` (the existing `getApiKey`/`setApiKey`). The model id lives in
  `config/typesafe.json` with the endpoint and thresholds.
- Every call is logged in `llm_calls` with `task = 'mailTriage'`, `provider = 'typesafe'`, the model id, `ms`,
  `ok`, and the error class — so Diagnose's per-task counter shows it (label "E-mailcontrole").

### 3.3 Settings → AI

- A section **"Snelle e-mailcontrole (TypeSafe Jev)"**: key field (masked, paste, forget), a **"Test verbinding"**
  button (one tiny call, toast with the result), and the switch **"Alle e-mail controleren op afspraken en
  acties"**, off by default and disabled without a key.
- The switch's sub-line: "Afzender, onderwerp en het begin van de tekst (zonder persoonsgegevens) gaan naar
  TypeSafe." All strings in NL/EN/AR via the prototype.

### 3.4 Verification gate

The docs site (docs.typesafe.ai) was not reachable from the build environment when this spec was written; the
fields above come from search results. **The plan's first task checks the exact request and response field
names, the model id, the Score answer shape and any rate limits against the docs** (needs `docs.typesafe.ai`
allowed in the environment's network settings), records them in `docs/typesafe.md`, and fixes the zod schema
before anything builds on it. Until then, fixtures are made up in the documented shape and labelled so.

## 4. Mail triage

### 4.1 Which mail

- When the switch is on, each mail step lists **all** new mail since the account's last sync (at most 200 per
  sync), not only approved senders. Newsletters and marketing are dropped before any call:
  - Gmail: the query adds `-category:promotions -category:social -category:forums`, and
    `-in:sent -in:drafts -in:chats -in:spam -in:trash` so the owner's own mail is never listed.
  - Graph: `inferenceClassification eq 'focused'` over `/me/messages`, dropping mail whose `parentFolderId` is one
    of the well-known `sentitems`, `drafts`, `junkemail` or `deleteditems` folders (resolved once per sync; a folder
    that answers 404 is skipped), so Archive and Inbox subfolders are still read. The approved senders' listing
    keeps every folder.
  - Both: the existing marketing subject rule (`nieuwsbrief|newsletter|aanbieding|korting|sale`).
  - Both: mail from the mailbox's own address is marked checked without a call and never proposed as a sender.
- Approved senders keep today's payment path (§4.3), and their mail is also checked for appointments and
  actions like any other mail.
- With the switch off, nothing changes from today.

### 4.2 One Jev call per mail

`state`: `{ from: <display name + domain>, subject, text: redact(body).slice(0, 600) }` — the same `redact()` the
model classifier uses today. Three questions:

| Key | Primitive | Options / levels |
|---|---|---|
| `payment` | Choice | `none`, `purchase`, `receipt`, `bnpl`, `invoice`, `refund`, `shipping` (each with a one-line description) |
| `appointment` | Choice | `none`, `new`, `changed_or_cancelled`, `reminder`, `needs_booking` |
| `action` | Score | `none` < `can_wait` < `this_week` < `today` |

Confidence bands (in `config/typesafe.json`): **act ≥ 0.80**, **check 0.50–0.80**, **ignore < 0.50**.

### 4.3 What each answer does

- **Payment**
  - Approved sender: Jev's class replaces the model call in `classify()` (rules still go first). A payment
    answer under 0.50 falls back to today's model classifier.
  - Unknown sender, a payment class other than `none` at ≥ 0.80: the sender is **proposed** (Plan → Te
    bevestigen → E-mail), exactly like discovery. Nothing is read out of a sender the owner has not approved.
- **Appointment** (not `none`) or **action** (`this_week` or `today`), at ≥ 0.50: one call to the configured
  AI model with a new prompt `mailTask@v1` reads out `{ title ≤ 60 chars, startsAt?, endsAt?, place?, dueAt?,
  action? }` from the redacted text (numbers and dates validated like other extractions). No model configured
  → title = subject, no dates. At 0.50–0.80 the item is flagged **"Klopt dit?"**.
- `changed_or_cancelled` with a matching open item (same sender, same day ± 1): that item is updated and
  marked "gewijzigd" (or "geannuleerd"); otherwise a new item.

### 4.4 Storage

New table `tasks` (migration 0017):

```
id, source ('mail'), mail_message_id → mail_messages.id (unique),
kind ('appointment' | 'action'), title, sender, starts_at, ends_at, due_at, place,
urgency (0–3, the action score), confidence (0–1), needs_check (0/1), change ('changed' | 'cancelled' | null),
status ('open' | 'done' | 'dismissed'), feedback ('right' | 'wrong' | null),
created_at, done_at
```

`mail_messages` gains `triaged_at` and `triage_tries` (same migration); `classification` records the payment
class, as today. No mail body is stored.

### 4.5 Alerts and notifications

- New alert kind **`task_urgent`**: an action at `today`, or an appointment starting within 48 h, when the
  item is created. Inbox message + notification (existing quiet hours and scheduling apply). Dedupe key
  `task_urgent:<task id>`.
- New alert kind **`appointment_soon`**: 18:00 the evening before an appointment's day; dedupe
  `appointment_soon:<task id>:<day>`. Cancelled when the item is done, dismissed or cancelled.
- Copy in NL/EN/AR via the prototype, tone rules of phone spec §12.3 (facts, no exclamation marks).

## 5. "Te doen" screen

- Route `/todo` (a hidden tab route like Inbox), reached from the drawer and from `task_urgent` /
  `appointment_soon` notifications.
- Groups: **Vandaag & urgent**, **Deze week**, **Later**, **Zonder datum**, then a collapsed **Gedaan (n)**.
  Grouping by `startsAt ?? dueAt` in Amsterdam time, and by `urgency` when there is no date.
- Row: calendar icon (appointment) or flag icon (action); title; meta line "Afzender · wo 14 okt 10:30 ·
  Plaats"; chip **Urgent** (urgency 3), **Klopt dit?** (needs check), **Gewijzigd**/**Geannuleerd**.
- Tap → sheet: all fields; buttons **Gedaan**, **Niet relevant**, **Open e-mail** (Gmail/Outlook web link of the
  message). A "Klopt dit?" item's sheet asks **Ja / Nee** first; the answer is stored in `feedback`, and "Nee"
  dismisses it.
- Empty state: one line and, when the switch is off, a button to Settings → AI.
- Demo: four made-up items (an appointment tomorrow, an urgent action, one this week, one without a date) so
  the prototype frame and the visual references have content.

## 6. Error handling

- Jev unreachable, 5xx or timeout: that mail's payment class falls back to today's path; triage for it is
  retried on the next sync (`triaged_at` stays empty, `triage_tries` counts up), at most 3 tries.
- 401: the switch shows "Sleutel geweigerd" in Settings → AI; no further calls until the key changes.
- 429: stop triage for this sync; the rest waits for the next one.
- Three failures in a row (timeout, network, 5xx), or the pass's time budget (`triageBudgetMs`, 20 s) spent: stop
  triage for this sync; mail not tried waits for the next one without using a try. Post-processing, alerts and the
  screen refresh run after the mail step, so triage must not hold them.
- Extraction failure: the item is still created with the subject as title.
- One bad mail never stops the rest (as today).

## 7. Testing

- Client: fixture requests and responses, error mapping, timeout, zod rejection of a malformed answer.
- Triage: bands (0.49 / 0.50 / 0.79 / 0.80), unknown-sender payment → proposal, approved-sender payment →
  extraction, change/cancel matching, switch off = today's behaviour, newsletter drop.
- Repo and migration on the test database; alerts and dedupe keys.
- Screens and drawer: rendering in NL/EN/AR, RTL side, current-row highlight, close paths, badge counts,
  light/dark tokens; drift check and visual references for the new frames.

## 8. Out of scope

- Writing to the mailbox or calendar (read-only stays read-only); adding items to the phone's calendar.
- Tasks from sources other than mail; manual task entry.
- iOS (Phase 10 remains deferred).
