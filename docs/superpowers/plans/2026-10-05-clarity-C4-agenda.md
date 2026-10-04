# Clarity C4: Agenda Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One Agenda list, grouped by day with no calendar view, that merges the to-dos and appointments (from mail and typed by hand) with the payments coming up (fixed costs, outstanding instalments, contract notice dates, yearly costs). The owner can add, edit, delete and tick items, picks an alert for each, and gets a local notification at the alert time. The old Todo route redirects here (C3 made the redirect).

**Architecture:** A pure engine (`src/engine/agenda.ts`, `src/engine/agendaPayments.ts`) turns plain rows into the day groups and works out each item's alert instant. One repo read module (`src/data/repos/agenda.ts`) feeds one loader (`src/services/agenda/load.ts`). Task writes extend `src/data/repos/tasks.ts` (typed fields, edit, delete, owner edit wins). Alerts go through the existing pipeline (`raiseAlert` / `dropPendingAlerts`, one new kind `agenda_alert`, the scheduler's quiet hours unchanged). The screen is `src/screens/Agenda.tsx`, built from the prototype frames of Task 1, plus two sheets (`agenda-item` for add/edit, `agenda-detail` for one item) that replace `task` and `task-add`.

**Tech Stack:** Expo SDK 57 / React Native 0.86, expo-router, drizzle-orm + expo-sqlite, TanStack Query, zustand, Jest + better-sqlite3.

**Spec:** `docs/superpowers/specs/2026-10-05-clarity-design.md` section 4 (Agenda), section 1 (areas, + button, routes), section 3 (update in place, C10), section 7 (sharing). Also `docs/superpowers/specs/2026-10-04-auto-record-design.md` decision 6 (contracts merge into fixed costs, C1).

## Rulings (the spec is silent or ambiguous; each is cheap to reverse)

- Ruling: the Agenda is the route `/agenda` (file `app/(tabs)/agenda/index.tsx`), the Past list is `/agenda/past`, and a filter travels as `?filter=appointments|todos|payments` — the spec names the area but no path, and C3's route table is written in C3's plan — cost if wrong: one rename in `agendaRoutes.ts` and the redirect file.
- Ruling: a reminder or to-do with a time is stored as kind `action` with a new column `due_time` ('HH:mm'); an appointment keeps `starts_at` — the existing `tasks` shape already separates the two kinds and the mail step reads them — cost if wrong: one column and `alertAtFor`.
- Ruling: the alert is stored as a relative choice (`alert_mode`: none, at, 15m, 1h, 1d) and the instant is derived, so moving the date moves the alert — cost if wrong: a stored instant instead of the mode.
- Ruling: a mail item with no chosen alert keeps today's alerts (`task_urgent`, and `appointment_soon` at 18:00 the evening before) and the row shows that time; the moment the owner picks an alert for it, `agenda_alert` replaces `appointment_soon` — cost if wrong: one `if` in `alertsForTask`.
- Ruling: payments show from today on (not the past); a fixed cost already paid this period is left out; a payment shows your share (the engine inputs already apply shares) — the "missing payment" question is C10's — cost if wrong: one filter.
- Ruling: outstanding instalments come from the open purchase schedules (`liability_purchases.schedule_json`) and, for a liability with none, from its due day and instalment until the balance is used up — C1 derives the balance — cost if wrong: one pure function.
- Ruling: yearly costs are the active provisions with a `next_due` and the calendar events of kind cost or admin that have no provision; after C6 turns provisions into yearly fixed costs, those arrive as ordinary fixed-cost occurrences and the provision query returns nothing — cost if wrong: delete one query.
- Ruling: a ticked to-do leaves the list at once and lives under Past, where it can be un-ticked; a past appointment greys out for 7 days and is also under Past (the daily close already marks it done) — cost if wrong: one filter.
- Ruling: Delete on a mail item sets it dismissed and marks it owner-edited (the row stays as the tombstone, so `UNIQUE(source_ref)` blocks the mail from re-adding it); Delete on a typed item removes the row — cost if wrong: none for the owner.
- Ruling: only typed, non-private items are shared with the household (as today); the typed time (`due_time`) and the notes are shared, the alert choice and the owner-edited flag never are — an alert is per phone — cost if wrong: one allowlist line.
- Ruling: the list looks 90 days ahead; undated open to-dos sit in "No date", open to-dos before today in "Overdue" — cost if wrong: one constant.

## Preconditions (landed before this plan runs)

- C2: the prototype parts are split by area (`prototype/parts/areas/<area>-screens.html` and `<area>-sheets.html`, shell sheets in `areas/shell-sheets.html`); the frames `s-todo`, `s-todo-empty`, `s-todo-shared` are already renamed `s-agenda`, `s-agenda-empty`, `s-agenda-shared` with the area header and `#fab-plus` (C2 R4); `sh-plus` has the rows "Appointment" and "Reminder or to-do", which open the existing `sh-task-add` until this plan (C2 R11). Every file path below that names a pre-C2 part (`4b-extra-screens.html`, `4d-shopping-sharing-screens.html`, `5b-extra-sheets.html`, `7b-extra-js.html`) is where the frame lived before the split: find it with `grep -rn 'id="s-agenda"' prototype/parts` (and the same for each id) and edit it where it lives now.
- C3: `/agenda` is a tab whose root renders the existing `Todo` screen until this plan replaces it (C3 R4); `/todo` is already a generated redirect to `/agenda?filter=todos` (`src/navigation/legacyRoutes.json`, `app/(legacy)/`); an area root is a `TabScreen` / `TabSectionList` with a `title` (it draws the area header: profile icon, title, Inbox bell, Assistant icon) and the + button is C3's `PlusFab`, drawn for the four roots by the tab layout, so a screen draws neither; `src/components/sheets/Plus.tsx` opens `task-add` for "Appointment" and "Reminder or to-do" and Task 10 re-points both to `openSheet('agenda-item', { kind })`.
- C1 decision 6: `commitments` carries `endDate` and `noticeDays` (columns `end_date`, `notice_days`). Task 4 step 1 verifies the names.
- `auto-p` delete tombstones and `nav-back` `goBack` are merged. Screens here call `goBack` for their back header.

## Global Constraints

- Prototype first: edit `prototype/parts/*.html`, `python prototype/build.py`, `node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`, update `tools/design-sync/tests/routes.json`, build the screen, capture references, `node tools/design-sync/check-drift.mjs`.
- Never hand-edit `theme/`, `i18n/` or `design/`. No hex or rgb outside `theme/`. No inline user-facing text: strings come from `i18n/<lang>.json` by id; composed sentences use `i18n/patterns.json`.
- English is the source copy; Dutch goes in `NL` and Arabic in `AR` at the anchors in `prototype/parts/10-extra-i18n.html`. Arabic mirrors the layout; times, amounts and dates never mirror (times are wrapped in an LTR isolate).
- One name per idea (spec section 2): **Agenda**, **Inbox**, **Fixed cost**, **Outstanding**, **Due**. The words commitment, provision, liability, candidate and calendar event never reach a screen.
- Drizzle migrations: `npx drizzle-kit generate --name <name>`, hand-edit the data part, add the file to `src/data/migrations/migrations.js`, `npx jest --clearCache`, verify with `npx drizzle-kit generate --name verify_noop` (no new file).
- Performance (AGENTS.md 7): one indexed read per view (screen query at most 10 ms and 15 statements on the perf seed), the list is virtualised, no work in render that belongs in a memo, invalidation through `src/hooks/queryKeys.ts` (a new root in `QUERY_READS`, a new kind in `WRITE_AREAS`).
- Layering: repos import nothing from services, hooks or integrations. Hooks call repo or service functions and write no queries.
- Security and privacy: never log a title, a place, a note, a sender address or mail text; log ids and counts only. A mail task's text never leaves the phone (sharing allowlist). Storage key strings for secrets are not touched.
- Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **All-day versus timed alerts.** An all-day item alerted "1 hour before" has no time to subtract from: it must alert at 09:00 on the day, never at 23:00 the evening before. A timed item at 00:30 with "1 hour before" alerts at 23:30 the day before. Pinned in Task 3.
2. **A later mail overwriting the owner's edit.** A reminder or change mail for an item the owner edited must change nothing (title, time, place, status). Pinned in Task 6.
3. **A deleted mail item coming back.** After Delete, the next mail sync with the same message (also after a reconnect, which renumbers local ids) must not add the task again. Pinned in Task 6.
4. **Day boundaries and DST.** Grouping, "Tomorrow", overdue and the 7-day grey window use the Amsterdam day, never the device's. An item at 23:30 on 25 Oct (the DST end) stays on 25 Oct. Pinned in Tasks 3 and 8.
5. **A paid or ended fixed cost still listed.** A fixed cost already paid this period must not show again on its due day; one past its contract end date must not be predicted; a contract's notice date still shows. Pinned in Task 4.

## File Structure

| File | Responsibility |
|---|---|
| `src/data/schema.ts` (modify `tasks`) | the new columns and indexes |
| `src/data/migrations/00NN_agenda_tasks.sql` | migration (NN = next free number at merge time; 0033 today) |
| `src/sharing/shareable.ts`, `src/sharing/adapters/task.ts` (modify) | share `notes` and `dueTime` |
| `src/engine/agenda.ts` (create) | `alertAtFor`, `buildAgenda`, types |
| `src/engine/agendaPayments.ts` (create) | commitment, notice, instalment and yearly payment occurrences |
| `src/engine/occurrence.ts` (modify) | `occurrencesBetween` |
| `src/data/repos/agenda.ts` (create) | `agendaTasks`, `activeCommitmentContracts`, `liabilitySchedules`, `yearlyCostRows` |
| `src/data/repos/tasks.ts` (modify) | typed add, `editTask`, `deleteTask`, owner edit wins |
| `src/integrations/mail/sync.ts` (modify) | skip updates for an owner-edited task |
| `src/services/agenda/load.ts` (create) | `loadAgenda` |
| `src/services/alerts/tasks.ts`, `types.ts`, `rules.ts`, `copy.ts`, `notifications/settings.ts`, `notifications/plan.ts` (modify) | `agenda_alert` |
| `src/hooks/queryKeys.ts` (modify) | `agenda` root, `agendaEdit` write |
| `src/hooks/agendaRows.ts` (create) | pure row and section builder (translated) |
| `src/hooks/useAgenda.ts` (create) | `useAgenda`, `useAgendaPast`, `useAgendaWrites` |
| `src/screens/Agenda.tsx`, `src/screens/AgendaPast.tsx`, `src/screens/agendaRoutes.ts` (create) | the screens |
| `src/components/sheets/AgendaItem.tsx`, `AgendaDetail.tsx` (create); `index.ts`, `src/state/overlay.ts` (modify) | the two sheets |
| `app/(tabs)/agenda/index.tsx` (modify), `past.tsx` (create), `_layout.tsx` (only if C3 made none) | routes |
| `prototype/parts/*`, `tools/design-sync/tests/routes.json` | frames (Task 1) |

---

### Task 1: Prototype frames, strings and references

**Files:**
- Modify: `prototype/parts/areas/agenda-screens.html` (the bodies of `s-agenda` and `s-agenda-empty`, the shared frame `s-agenda-shared`, and the new `s-agenda-past`)
- Modify: `prototype/parts/areas/agenda-sheets.html` (replace `sh-task` and `sh-task-add` by `sh-agenda-detail`, `sh-agenda-item`, `sh-agenda-item-edit`)
- Modify: `prototype/parts/areas/shell-sheets.html` (the `sh-plus` rows "Appointment" and "Reminder or to-do" open `sh-agenda-item`)
- Modify: the SCREENS list in `prototype/parts/7-js.html` (add `['agenda-past','Agenda — past']` to the Agenda group C2 made) and the to-do helper `toggleTodoDone` in `prototype/parts/7b-extra-js.html` (becomes `setAgendaFilter`)
- Modify: `prototype/parts/10-extra-i18n.html` (NL and AR entries above the anchors)
- Modify: `tools/design-sync/tests/routes.json`
- Regenerated, never hand-edited: `design/`, `i18n/`, `theme/`

**Interfaces:**
- Produces: screen ids `agenda`, `agenda-empty`, `agenda-shared`, `agenda-past`; sheet ids `sh-agenda-detail`, `sh-agenda-item`, `sh-agenda-item-edit`; string ids (slugs of the English) used by Tasks 8-10: `agenda`, `appointments`, `to-dos`, `payments`, `all-day`, `overdue`, `past`, `added-by-hand`, `email`, `notice-deadline`, `yearly-cost`, `alert`, `alert-the-day-before`, `no-alert`, `at-time`, `on-the-day-9-00`, `15-min-before`, `1-hour-before`, `1-day-before`, `new-appointment`, `new-reminder`, `edit-appointment`, `edit-reminder`, `appointment`, `reminder`, `time-optional`, `place-optional`, `notes`, `title`, `nothing-coming-up-add-an-appointment-or-a-reminder`, `add-an-appointment-or-a-reminder`, `delete-this-item`, `it-will-not-come-back-from-your-mail`, `your-changes-win-over-later-emails`, `mark-as-not-done`, `show-past-items`.

- [ ] **Step 1: List which strings already exist, so none is duplicated**

Run: `for k in "Agenda" "Appointments" "To-dos" "Payments" "All day" "Overdue" "Past" "Tomorrow" "Fixed cost" "Outstanding" "Notes" "Title" "Date" "Delete" "Save" "Alert" "Email" "Done" "No date"; do printf "%s: " "$k"; grep -c "'$k':" prototype/parts/10-extra-i18n.html; done`
Expected: a count per key. A key with count 1 or more is skipped in Step 5 (its Dutch and Arabic wording already exists; use that one). C2 adds most of the area names, so `Agenda`, `Fixed cost` and `Outstanding` are likely present.

- [ ] **Step 2: The Agenda frames**

In `prototype/parts/areas/agenda-screens.html`, replace the sections `s-agenda` and `s-agenda-empty` (C2 renamed them from the Todo frames) by the two below and add `s-agenda-past`. In every snippet below keep the lines C2 put in the existing frame for the area header (the `<div class="header area">` block with the profile icon, the title, the Inbox bell and the Assistant icon) and for the `#fab-plus` button, instead of the simplified `header` and `fab` lines shown here: only the `.scroll` content is new.

```html
      <!-- Agenda (spec 2026-10-05 §4): one list grouped by day, no calendar. Rows: hour or "All day", title, place, source,
           alert time. Payments show their amount and open their fixed cost or outstanding item. A to-do ends in a round
           tick. Filters: All, Appointments, To-dos, Payments. The area header and the + button are C3's (class "fab"). -->
      <section class="screen" id="s-agenda" data-tab="agenda" data-component="Screen/Agenda">
        <div class="header"><div class="h-left"><button class="icon-btn" onclick="go('settings')" aria-label="Settings"><svg class="i"><use href="#i-user"/></svg></button><div class="t-title">Agenda</div></div><div class="h-right"><button class="icon-btn" onclick="go('inbox')" aria-label="Inbox"><svg class="i"><use href="#i-bell"/></svg></button><button class="icon-btn" onclick="go('chat')" aria-label="Assistant"><svg class="i"><use href="#i-chat"/></svg></button></div></div>
        <div class="scroll">
          <div class="chips scroll-x" style="margin-top:4px" data-component="Chip">
            <button class="chip filter" aria-pressed="true" onclick="setAgendaFilter(this)">All</button>
            <button class="chip filter" aria-pressed="false" onclick="setAgendaFilter(this)">Appointments</button>
            <button class="chip filter" aria-pressed="false" onclick="setAgendaFilter(this)">To-dos</button>
            <button class="chip filter" aria-pressed="false" onclick="setAgendaFilter(this)">Payments</button>
          </div>
          <div class="section-header" style="margin-top:20px"><span class="t-section">Overdue</span></div>
          <div class="list" data-kind="todo">
            <button class="row two" onclick="openSheet('sh-agenda-detail')"><span class="tile" style="--c:var(--color-brand)"><svg class="i"><use href="#i-flag"/></svg></span><div class="main"><div class="l1"><span class="name" translate="no">Formulier school terugsturen</span></div><div class="l2"><span>by 17 Sep</span> · <span>Email</span> · <span translate="no">School</span></div></div><span class="tick" role="checkbox" aria-checked="false" onclick="event.stopPropagation();this.classList.toggle('on')"><svg class="i"><use href="#i-check"/></svg></span></button>
          </div>
          <div class="section-header"><span class="t-section">Today</span></div>
          <div class="list" data-kind="appointment payment">
            <button class="row two" onclick="openSheet('sh-agenda-detail')"><span class="tile" style="--c:var(--color-brand)"><svg class="i"><use href="#i-calendar"/></svg></span><div class="main"><div class="l1"><span class="name" translate="no">Tandarts — controle</span></div><div class="l2"><span dir="ltr">10:30</span> · <span translate="no">Tandartspraktijk Centrum</span> · <span>Email</span> · <span translate="no">Tandarts</span></div><div class="l2"><span>Alert</span> <span dir="ltr">09:30</span></div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
            <button class="row two" onclick="go('plan-fixed-detail')"><span class="tile" style="--c:var(--cat-wonen)"><svg class="i"><use href="#i-bank"/></svg></span><div class="main"><div class="l1"><span class="name">Rent</span></div><div class="l2"><span>All day</span> · <span>Fixed cost</span></div></div><span class="val">€ 1.150,00</span><svg class="i chev"><use href="#i-chev-r"/></svg></button>
          </div>
          <div class="section-header"><span class="t-section">Tomorrow</span></div>
          <div class="list" data-kind="todo payment">
            <button class="row two" onclick="openSheet('sh-agenda-detail')"><span class="tile" style="--c:var(--color-brand)"><svg class="i"><use href="#i-flag"/></svg></span><div class="main"><div class="l1"><span class="name" translate="no">Huurverhoging bekijken</span></div><div class="l2"><span>All day</span> · <span>Added by hand</span></div><div class="l2"><span>Alert</span> <span dir="ltr">09:00</span></div></div><span class="tick" role="checkbox" aria-checked="false" onclick="event.stopPropagation();this.classList.toggle('on')"><svg class="i"><use href="#i-check"/></svg></span></button>
            <button class="row two" onclick="go('plan-liabilities')"><span class="tile" style="--c:var(--cat-bezorgd)"><svg class="i"><use href="#i-card"/></svg></span><div class="main"><div class="l1"><span class="name" translate="no">Klarna</span></div><div class="l2"><span>All day</span> · <span>Outstanding</span></div></div><span class="val">€ 47,50</span><svg class="i chev"><use href="#i-chev-r"/></svg></button>
          </div>
          <div class="section-header"><span class="t-section" translate="no">Thu 8 Oct</span></div>
          <div class="list" data-kind="payment">
            <button class="row two" onclick="go('plan-fixed-detail')"><span class="tile" style="--c:var(--cat-abonnementen)"><svg class="i"><use href="#i-clock"/></svg></span><div class="main"><div class="l1"><span class="name" translate="no">Energie</span></div><div class="l2"><span>All day</span> · <span>Notice deadline</span></div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
          </div>
          <div class="section-header"><span class="t-section">No date</span></div>
          <div class="list" data-kind="todo">
            <button class="row two" onclick="openSheet('sh-agenda-detail')"><span class="tile" style="--c:var(--color-brand)"><svg class="i"><use href="#i-flag"/></svg></span><div class="main"><div class="l1"><span class="name" translate="no">Paspoort verlengen — afspraak maken</span><span class="chip sm">Urgent</span></div><div class="l2"><span>Email</span> · <span translate="no">Gemeente Utrecht</span></div></div><span class="tick" role="checkbox" aria-checked="false" onclick="event.stopPropagation();this.classList.toggle('on')"><svg class="i"><use href="#i-check"/></svg></span></button>
          </div>
          <div class="section-header"><span class="t-section">Past</span><a href="#" onclick="go('agenda-past');return false">Show past items</a></div>
        </div>
        <button class="fab" onclick="openSheet('sh-plus')" aria-label="Add"><svg class="i"><use href="#i-plus"/></svg></button>
      </section>

      <section class="screen" id="s-agenda-empty" data-tab="agenda" data-component="Screen/Agenda-Empty">
        <div class="header"><div class="h-left"><button class="icon-btn" onclick="go('settings')" aria-label="Settings"><svg class="i"><use href="#i-user"/></svg></button><div class="t-title">Agenda</div></div><div class="h-right"><button class="icon-btn" onclick="go('inbox')" aria-label="Inbox"><svg class="i"><use href="#i-bell"/></svg></button><button class="icon-btn" onclick="go('chat')" aria-label="Assistant"><svg class="i"><use href="#i-chat"/></svg></button></div></div>
        <div class="scroll">
          <div class="empty" data-component="EmptyState"><svg class="i"><use href="#i-calendar"/></svg><div>Nothing coming up. Add an appointment or a reminder.</div><button class="btn primary" onclick="openSheet('sh-agenda-item')">Add an appointment or a reminder</button></div>
        </div>
        <button class="fab" onclick="openSheet('sh-plus')" aria-label="Add"><svg class="i"><use href="#i-plus"/></svg></button>
      </section>

      <section class="screen no-tabs" id="s-agenda-past" data-tab="agenda" data-component="Screen/Agenda-Past">
        <div class="header"><div class="h-left"><button class="icon-btn" onclick="back()" aria-label="Back"><svg class="i"><use href="#i-chev-l"/></svg></button><div class="t-title">Past</div></div></div>
        <div class="scroll">
          <div class="list" style="margin-top:20px">
            <button class="row two ink-3" onclick="openSheet('sh-agenda-detail')"><span class="tile" style="--c:var(--color-brand)"><svg class="i"><use href="#i-calendar"/></svg></span><div class="main"><div class="l1"><span class="name" translate="no">Keuring auto</span></div><div class="l2"><span translate="no">2 Oct</span> <span dir="ltr">09:00</span> · <span>Email</span> · <span translate="no">Garage</span></div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
            <button class="row two ink-3" onclick="openSheet('sh-agenda-detail')"><span class="tile" style="--c:var(--color-brand)"><svg class="i"><use href="#i-flag"/></svg></span><div class="main"><div class="l1"><span class="name" translate="no">Tandartsrekening betalen</span></div><div class="l2"><span>Added by hand</span></div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
          </div>
        </div>
      </section>
```

Check the icon ids used exist: `grep -c 'id="i-user"\|id="i-card"\|id="i-clock"\|id="i-bank"\|id="i-plus"\|id="i-chev-l"' prototype/parts/2-shell.html` — Expected: 6. If one is missing, take the nearest existing symbol name from `grep -o 'id="i-[a-z-]*"' prototype/parts/2-shell.html` and use it in the frame (do not add a new icon).

- [ ] **Step 3: Shared frame**

In `prototype/parts/4d-shopping-sharing-screens.html`, replace `s-todo-shared` (line 364 onward, to its closing `</section>`) with a copy of the `s-agenda` header and filter chips followed by a section `This week` holding two typed rows that carry the sharing marker used by the old frame (`<span class="by">` author marker, copy it verbatim from the removed `s-todo-shared` rows) and the footer line `Only to-dos you typed are shared. To-dos from your mail stay on this phone.` Give the section `id="s-agenda-shared" data-tab="agenda" data-component="Screen/Agenda-Shared"`.

- [ ] **Step 4: Sheets**

In `prototype/parts/5b-extra-sheets.html` replace the two `sh-task` sheets (lines 229-262 region, both the `sh-task-add` and the `sh-task` blocks and the comment above the second) with:

```html
        <!-- Agenda item (spec 2026-10-05 §4): one item's fields. Typed items: Edit, Delete, Done. Mail items: the same, plus
             Open e-mail; editing a mail item says the owner's edit wins over a later mail. Payments never open this sheet. -->
        <div class="sheet" id="sh-agenda-detail" hidden data-component="Sheet/AgendaDetail">
          <div class="handle"></div>
          <div class="sheet-body">
            <div class="t-title" translate="no">Tandarts — controle</div>
            <div class="t-meta ink-2" style="margin-top:4px" translate="no">Halfjaarlijkse controle; neem je zorgpas mee.</div>
            <div class="list t-body" style="margin-top:12px">
              <div class="kv" style="min-height:40px"><span class="k">Date</span><span><span>Tomorrow</span> <span dir="ltr">10:30</span></span></div>
              <div class="kv" style="min-height:40px"><span class="k">Place</span><span translate="no">Tandartspraktijk Centrum</span></div>
              <div class="kv" style="min-height:40px"><span class="k">Alert</span><span><span>1 hour before</span> <span dir="ltr">09:30</span></span></div>
              <div class="kv" style="min-height:40px"><span class="k">From</span><span translate="no">Tandarts</span></div>
            </div>
          </div>
          <div class="sticky">
            <div class="btn-row" style="margin-top:0"><button class="btn primary" onclick="closeSheet()">Done@2</button><button class="btn secondary" onclick="openSheet('sh-agenda-item-edit')">Edit</button></div>
            <button class="btn text" style="width:100%;margin-top:8px" onclick="closeSheet()">Open e-mail</button>
            <button class="btn text c-over" style="width:100%" onclick="closeSheet()">Delete</button>
          </div>
        </div>
        <div class="sheet" id="sh-agenda-item" hidden data-component="Sheet/AgendaItem">
          <div class="handle"></div>
          <div class="sheet-body">
            <div class="t-title">New appointment</div>
            <div class="field"><label>Title</label><label class="input"><input placeholder="" autofocus></label></div>
            <div class="field"><label>Date</label><label class="input"><input type="date" value="2026-10-08"></label></div>
            <div class="field"><label>Time (optional)</label><label class="input"><input type="time"></label></div>
            <div class="field"><label>Place (optional)</label><label class="input"><input placeholder=""></label></div>
            <div class="field"><label>Alert</label>
              <div class="chips scroll-x"><button class="chip filter" aria-pressed="false">No alert</button><button class="chip filter" aria-pressed="true">On the day, 9:00</button><button class="chip filter" aria-pressed="false">1 day before</button></div></div>
            <div class="field"><label>Notes</label><label class="input"><input placeholder=""></label></div>
          </div>
          <div class="sticky"><button class="btn primary" onclick="closeSheet();toast('Saved')">Save</button></div>
        </div>
        <div class="sheet" id="sh-agenda-item-edit" hidden data-component="Sheet/AgendaItem-Edit">
          <div class="handle"></div>
          <div class="sheet-body">
            <div class="t-title">Edit appointment</div>
            <div class="field"><label>Title</label><label class="input"><input value="Tandarts — controle"></label></div>
            <div class="field"><label>Date</label><label class="input"><input type="date" value="2026-10-06"></label></div>
            <div class="field"><label>Time (optional)</label><label class="input"><input type="time" value="10:30"></label></div>
            <div class="field"><label>Place (optional)</label><label class="input"><input value="Tandartspraktijk Centrum"></label></div>
            <div class="field"><label>Alert</label>
              <div class="chips scroll-x"><button class="chip filter" aria-pressed="false">No alert</button><button class="chip filter" aria-pressed="false">At time</button><button class="chip filter" aria-pressed="false">15 min before</button><button class="chip filter" aria-pressed="true">1 hour before</button><button class="chip filter" aria-pressed="false">1 day before</button></div></div>
            <div class="field"><label>Notes</label><label class="input"><input value="Neem je zorgpas mee."></label></div>
            <div class="t-meta ink-2" style="margin-top:12px">Your changes win over later emails.</div>
          </div>
          <div class="sticky"><button class="btn primary" onclick="closeSheet();toast('Saved')">Save</button><button class="btn text c-over" style="width:100%;margin-top:8px" onclick="openDialog('dlg-agenda-delete')">Delete</button></div>
        </div>
```

Add the delete dialog next to the other `dlg-*` dialogs (find them with `grep -n 'id="dlg-' prototype/parts/*.html | head -3` and copy that markup pattern, safe choice `Cancel` first and focused):
- title `Delete this item?`, body `It will not come back from your mail.`, buttons `Cancel` (default) and `Delete`, `id="dlg-agenda-delete" data-component="Dialog"`.

- [ ] **Step 5: Strings**

In `prototype/parts/10-extra-i18n.html`, above `/* NL anchor … */` add (skip any key Step 1 found):

```js
  'Appointments':'Afspraken','To-dos':'Taken','Payments':'Betalingen','All day':'Hele dag','Overdue':'Te laat','Past':'Verleden',
  'Tomorrow':'Morgen','Added by hand':'Zelf toegevoegd','Email':'E-mail','Notice deadline':'Opzeggen uiterlijk','Yearly cost':'Jaarlijkse kosten',
  'Alert':'Melding','Alert the day before':'Melding de dag ervoor','No alert':'Geen melding','At time':'Op het tijdstip','On the day, 9:00':'Op de dag, 9:00',
  '15 min before':'15 min ervoor','1 hour before':'1 uur ervoor','1 day before':'1 dag ervoor',
  'New appointment':'Nieuwe afspraak','New reminder':'Nieuwe herinnering','Edit appointment':'Afspraak aanpassen','Edit reminder':'Herinnering aanpassen',
  'Appointment':'Afspraak','Reminder':'Herinnering','Time (optional)':'Tijd (optioneel)','Place (optional)':'Plaats (optioneel)','Notes':'Notities','Title':'Titel',
  'Nothing coming up. Add an appointment or a reminder.':'Niets op de planning. Voeg een afspraak of herinnering toe.',
  'Add an appointment or a reminder':'Voeg een afspraak of herinnering toe',
  'Delete this item?':'Dit item verwijderen?','It will not come back from your mail.':'Het komt niet terug uit je e-mail.',
  'Your changes win over later emails.':'Jouw wijzigingen gelden boven latere e-mails.','Mark as not done':'Markeer als niet gedaan','Show past items':'Toon eerdere items',
  'Only to-dos you typed are shared. To-dos from your mail stay on this phone.':'Alleen taken die je zelf typt worden gedeeld. Taken uit je e-mail blijven op deze telefoon.',
```

and above `/* AR anchor … */`:

```js
  'Appointments':'المواعيد','To-dos':'المهام','Payments':'المدفوعات','All day':'طوال اليوم','Overdue':'متأخرة','Past':'السابقة',
  'Tomorrow':'غدًا','Added by hand':'أُضيف يدويًا','Email':'البريد الإلكتروني','Notice deadline':'آخر موعد للإشعار','Yearly cost':'تكلفة سنوية',
  'Alert':'تنبيه','Alert the day before':'تنبيه قبل يوم','No alert':'بدون تنبيه','At time':'في الوقت المحدد','On the day, 9:00':'في اليوم نفسه، 9:00',
  '15 min before':'قبل 15 دقيقة','1 hour before':'قبل ساعة','1 day before':'قبل يوم',
  'New appointment':'موعد جديد','New reminder':'تذكير جديد','Edit appointment':'تعديل الموعد','Edit reminder':'تعديل التذكير',
  'Appointment':'موعد','Reminder':'تذكير','Time (optional)':'الوقت (اختياري)','Place (optional)':'المكان (اختياري)','Notes':'ملاحظات','Title':'العنوان',
  'Nothing coming up. Add an appointment or a reminder.':'لا شيء قادم. أضف موعدًا أو تذكيرًا.',
  'Add an appointment or a reminder':'أضف موعدًا أو تذكيرًا',
  'Delete this item?':'حذف هذا العنصر؟','It will not come back from your mail.':'لن يعود من بريدك.',
  'Your changes win over later emails.':'تعديلاتك لها الأولوية على الرسائل اللاحقة.','Mark as not done':'وضع علامة غير منجز','Show past items':'عرض العناصر السابقة',
  'Only to-dos you typed are shared. To-dos from your mail stay on this phone.':'تتم مشاركة المهام التي كتبتها أنت فقط. المهام من بريدك تبقى على هذا الهاتف.',
```

`Delete`, `Save`, `Edit`, `Done`, `Open e-mail`, `Date`, `Place`, `From`, `Today`, `No date`, `All`, `Is this right?`, `Urgent`, `Rent` already exist (the old Todo and Task frames used them); Step 1's grep confirms `Date`, `Delete`, `Save`.

- [ ] **Step 6: Frame glue, screen list, routes.json**

`prototype/parts/7-js.html:54`: in the `'Vandaag'` group replace `['todo','To do'],['todo-empty','To do — empty']` with nothing, and add a group after it: `['Agenda', [['agenda','Agenda'],['agenda-empty','Agenda — empty'],['agenda-past','Agenda — past']]]`. `prototype/parts/7b-extra-js.html:142`: replace `['todo-shared', 'To do — shared markers']` by `['agenda-shared', 'Agenda — shared markers']`. `prototype/parts/7b-extra-js.html:139`: replace `toggleTodoDone` with:

```js
function setAgendaFilter(b){ b.parentNode.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c === b ? 'true' : 'false')); const i = [...b.parentNode.children].indexOf(b); const kinds = [null, 'appointment', 'todo', 'payment'][i]; document.querySelectorAll('#s-agenda .list').forEach(l => { l.hidden = !!kinds && !l.dataset.kind.split(' ').includes(kinds); }); }
```

`tools/design-sync/tests/routes.json`: in `screens` delete `todo`, `todo-empty`, `todo-shared`; add

```json
    "agenda": { "route": "/agenda", "status": "planned", "group": "Agenda", "label": "Agenda" },
    "agenda-empty": { "route": "/agenda?state=empty", "status": "planned", "group": "Agenda", "label": "Agenda — empty" },
    "agenda-shared": { "route": "/agenda?state=shared", "status": "planned", "group": "Delen", "label": "Agenda — shared markers" },
    "agenda-past": { "route": "/agenda/past", "status": "planned", "group": "Agenda", "label": "Agenda — past" },
```

and in `sheets` delete `sh-task`, `sh-task-add` and add

```json
    "sh-agenda-detail": { "route": "/agenda?sheet=sh-agenda-detail", "status": "planned", "label": "AgendaDetail" },
    "sh-agenda-item": { "route": "/agenda?sheet=sh-agenda-item", "status": "planned", "label": "AgendaItem" },
    "sh-agenda-item-edit": { "route": "/agenda?sheet=sh-agenda-item-edit", "status": "planned", "label": "AgendaItem (edit)" },
```

(An entry whose frame is gone fails the drift check, so the old entries go in the same change.)

- [ ] **Step 7: Build, regenerate, capture, drift**

Run:
```
python prototype/build.py
node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs
node tools/design-sync/gen-icons.mjs
node tools/design-sync/capture-run.mjs
node tools/design-sync/check-drift.mjs
```
Expected: build prints no error; `gen-strings.mjs --check` is clean (every new key has Dutch and Arabic); drift reports 0 problems; `design/reference/{en,nl,ar}/agenda.png`, `agenda-empty.png`, `agenda-shared.png`, `agenda-past.png` and `design/reference/en/sh-agenda-*.png` exist. Open `design/reference/ar/agenda.png`: the filter chips and the tick are mirrored (tick at the left), the amounts and times are not.

- [ ] **Step 8: Commit**

```bash
git add prototype tools/design-sync/tests/routes.json design theme i18n src/components/icons.gen.ts
git commit -m "feat(agenda): prototype frames, strings and references for the Agenda" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Schema, migration and sharing allowlist

**Files:**
- Modify: `src/data/schema.ts:481-511` (the `tasks` table)
- Create: `src/data/migrations/0033_agenda_tasks.sql` (generated; the number is the next free one at merge time), `src/data/migrations/meta/*` (generated)
- Modify: `src/data/migrations/migrations.js`
- Modify: `src/sharing/shareable.ts:12`, `src/sharing/adapters/task.ts:17-30`
- Test: `src/data/__tests__/agendaTasksMigration.test.ts`, `src/sharing/__tests__/taskAgendaFields.test.ts`

**Interfaces:**
- Produces: `tasks.notes: string | null`, `tasks.dueTime: string | null` ('HH:mm'), `tasks.alertMode: 'none' | 'at' | '15m' | '1h' | '1d' | null`, `tasks.ownerEdited: number` (0/1), indexes `tasks_starts_idx`, `tasks_due_idx`; share allowlist for `task` gains `notes`, `dueTime`.

- [ ] **Step 1: Write the failing tests**

`src/data/__tests__/agendaTasksMigration.test.ts`:

```ts
import { makeTestDb } from './testDb';

test('tasks carry the agenda columns with their defaults', () => {
  const { raw } = makeTestDb();
  raw.prepare("insert into tasks (source, kind, title, sender, confidence, created_at) values ('manual', 'action', 'x', '', 1, '2026-10-05T00:00:00Z')").run();
  const row = raw.prepare('select notes, due_time, alert_mode, owner_edited from tasks').get() as Record<string, unknown>;
  expect(row).toEqual({ notes: null, due_time: null, alert_mode: null, owner_edited: 0 });
});

test('the day columns are indexed', () => {
  const { raw } = makeTestDb();
  const names = (raw.prepare("pragma index_list('tasks')").all() as { name: string }[]).map((i) => i.name);
  expect(names).toEqual(expect.arrayContaining(['tasks_starts_idx', 'tasks_due_idx']));
});
```

`src/sharing/__tests__/taskAgendaFields.test.ts`:

```ts
import { assertShareable, onlyShareable } from '../shareable';

test('a typed to-do shares its time and notes, never its alert or the owner-edited flag', () => {
  const kept = onlyShareable('task', { title: 'a', dueTime: '10:30', notes: 'bring the card', alertMode: '1h', ownerEdited: 1 });
  expect(kept).toEqual({ title: 'a', dueTime: '10:30', notes: 'bring the card' });
  expect(() => assertShareable('task', { alertMode: '1h', ownerEdited: 1, dueTime: '10:30' })).not.toThrow();
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest src/data/__tests__/agendaTasksMigration.test.ts src/sharing/__tests__/taskAgendaFields.test.ts`
Expected: FAIL (`no such column: due_time`; the allowlist test fails on the extra keys).

- [ ] **Step 3: Implement the schema and the generated migration**

In `src/data/schema.ts`, inside `tasks` after `updatedAt` add:

```ts
  notes: text('notes'),
  dueTime: text('due_time'),                            // 'HH:mm', Amsterdam local: a typed to-do's time (an action has only a day otherwise)
  // Agenda alert, relative to the item. null: the default for its kind (typed: 1 h before a timed item, 09:00 on the day
  // of an all-day one; mail: today's alerts). The instant is derived (engine/agenda alertAtFor), never stored.
  alertMode: text('alert_mode', { enum: ['none', 'at', '15m', '1h', '1d'] }),
  ownerEdited: integer('owner_edited').notNull().default(0), // 1: the owner changed it; a later mail does not overwrite it
```

and in the index list `index('tasks_starts_idx').on(t.startsAt), index('tasks_due_idx').on(t.dueAt),`.

Run: `npx drizzle-kit generate --name agenda_tasks`. Open the new `.sql`: it must hold four `ALTER TABLE tasks ADD ...` statements and two `CREATE INDEX` statements and nothing else. Add `import m0033 from './0033_agenda_tasks.sql';` and `m0033` to the bundle in `src/data/migrations/migrations.js` (copy the way `m0032` is imported and listed).

In `src/sharing/shareable.ts` change the task line to:
```ts
  task: ['kind', 'title', 'summary', 'startsAt', 'endsAt', 'dueAt', 'dueTime', 'place', 'notes', 'status', 'doneAt'], // owner-typed only; never alertMode (an alert is per phone)
```
In `src/sharing/adapters/task.ts` after the `dueAt` line of `validFields` add:
```ts
  if (when(f.dueTime, /^\d{2}:\d{2}$/) !== undefined) out.dueTime = when(f.dueTime, /^\d{2}:\d{2}$/)!;
  if (nullableText(f.notes, 1000) !== undefined) out.notes = nullableText(f.notes, 1000)!;
```

- [ ] **Step 4: Run to verify they pass, and the migration is a no-op on a second generate**

Run: `npx jest --clearCache && npx jest src/data/__tests__/agendaTasksMigration.test.ts src/sharing/__tests__/taskAgendaFields.test.ts src/sharing && npx drizzle-kit generate --name verify_noop`
Expected: PASS; the last command prints that nothing changed and creates no file.

- [ ] **Step 5: Commit**

```bash
git add src/data src/sharing
git commit -m "feat(agenda): task notes, time, alert mode and owner-edited flag (migration, share allowlist)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Engine: alert instants and the day groups

**Files:**
- Create: `src/engine/agenda.ts`
- Test: `src/engine/__tests__/agenda.test.ts`

**Interfaces:**
- Consumes: `addDays` from `@/lib/dateMath`.
- Produces (all exported from `src/engine/agenda.ts`):
  - `type AlertMode = 'none' | 'at' | '15m' | '1h' | '1d'`, `type AgendaFilter = 'all' | 'appointments' | 'todos' | 'payments'`
  - `type PaymentSource = 'fixed_cost' | 'outstanding' | 'contract_notice' | 'yearly_cost'`, `type PaymentTarget = { type: 'commitment' | 'liability' | 'provision' | 'calendar'; id: number }`
  - `interface AgendaTask { id: number; source: 'mail' | 'manual'; kind: 'appointment' | 'action'; title: string; startsAt: string | null; endsAt: string | null; dueAt: string | null; dueTime: string | null; place: string | null; notes: string | null; alertMode: AlertMode | null; status: 'open' | 'done' | 'dismissed'; urgency: number; sender: string }`
  - `interface AgendaPayment { key: string; source: PaymentSource; label: string; amountCents: number | null; day: string; target: PaymentTarget }`
  - `interface AgendaItem { key: string; type: 'appointment' | 'todo' | 'payment'; sourceKind: 'mail' | 'manual' | PaymentSource; day: string | null; time: string | null; title: string; place: string | null; sender: string | null; amountCents: number | null; alertAt: string | null; done: boolean; past: boolean; urgent: boolean; taskId?: number; target?: PaymentTarget }`
  - `interface AgendaView { overdue: AgendaItem[]; days: { day: string; items: AgendaItem[] }[]; noDate: AgendaItem[] }`
  - `const ALL_DAY_ALERT_TIME = '09:00'`, `const PAST_VISIBLE_DAYS = 7`, `const HORIZON_DAYS = 90`
  - `minusMinutes(stamp: string, n: number): string`
  - `alertAtFor(t: Pick<AgendaTask, 'source' | 'kind' | 'startsAt' | 'dueAt' | 'dueTime' | 'alertMode'>): string | null`
  - `buildAgenda(i: { today: string; tasks: AgendaTask[]; payments: AgendaPayment[]; filter: AgendaFilter }): AgendaView`

- [ ] **Step 1: Write the failing tests**

`src/engine/__tests__/agenda.test.ts`:

```ts
import { alertAtFor, buildAgenda, minusMinutes, type AgendaPayment, type AgendaTask } from '../agenda';

const T = (o: Partial<AgendaTask>): AgendaTask => ({
  id: 1, source: 'manual', kind: 'appointment', title: 't', startsAt: null, endsAt: null, dueAt: null, dueTime: null, place: null, notes: null,
  alertMode: null, status: 'open', urgency: 0, sender: '', ...o,
});
const P = (o: Partial<AgendaPayment>): AgendaPayment => ({ key: 'pay:fixed_cost:1:2026-10-23', source: 'fixed_cost', label: 'Rent', amountCents: 115000, day: '2026-10-23', target: { type: 'commitment', id: 1 }, ...o });

describe('alertAtFor', () => {
  test('a typed timed item alerts 1 h before by default', () => {
    expect(alertAtFor(T({ startsAt: '2026-10-08T10:30' }))).toBe('2026-10-08T09:30');
  });
  test('a typed all-day item alerts at 09:00 on the day by default', () => {
    expect(alertAtFor(T({ kind: 'action', dueAt: '2026-10-08' }))).toBe('2026-10-08T09:00');
  });
  test('15 min, at time and 1 day before on a timed item', () => {
    const base = { startsAt: '2026-10-08T10:30' };
    expect(alertAtFor(T({ ...base, alertMode: '15m' }))).toBe('2026-10-08T10:15');
    expect(alertAtFor(T({ ...base, alertMode: 'at' }))).toBe('2026-10-08T10:30');
    expect(alertAtFor(T({ ...base, alertMode: '1d' }))).toBe('2026-10-07T10:30');
  });
  test('an all-day item cannot subtract minutes: 1 h and 15 min fall back to 09:00 on the day; 1 day before is 09:00 the day before', () => {
    const base = { kind: 'action' as const, dueAt: '2026-10-08' };
    expect(alertAtFor(T({ ...base, alertMode: '1h' }))).toBe('2026-10-08T09:00');
    expect(alertAtFor(T({ ...base, alertMode: '15m' }))).toBe('2026-10-08T09:00');
    expect(alertAtFor(T({ ...base, alertMode: '1d' }))).toBe('2026-10-07T09:00');
  });
  test('1 h before 00:30 is 23:30 the day before', () => {
    expect(alertAtFor(T({ startsAt: '2026-10-08T00:30' }))).toBe('2026-10-07T23:30');
  });
  test('a typed to-do with a time uses it', () => {
    expect(alertAtFor(T({ kind: 'action', dueAt: '2026-10-08', dueTime: '17:00' }))).toBe('2026-10-08T16:00');
  });
  test('none, and an undated item, have no alert', () => {
    expect(alertAtFor(T({ startsAt: '2026-10-08T10:30', alertMode: 'none' }))).toBeNull();
    expect(alertAtFor(T({ kind: 'action' }))).toBeNull();
  });
  test('a mail appointment with no chosen alert keeps 18:00 the evening before; a mail action has none', () => {
    expect(alertAtFor(T({ source: 'mail', startsAt: '2026-10-08T10:30' }))).toBe('2026-10-07T18:00');
    expect(alertAtFor(T({ source: 'mail', dueAt: '2026-10-08' }))).toBe('2026-10-07T18:00');
    expect(alertAtFor(T({ source: 'mail', kind: 'action', dueAt: '2026-10-08' }))).toBeNull();
  });
  test('minusMinutes is wall-clock arithmetic', () => {
    expect(minusMinutes('2026-03-01T00:10', 20)).toBe('2026-02-28T23:50');
  });
});

describe('buildAgenda', () => {
  const today = '2026-10-05';
  const run = (tasks: AgendaTask[], payments: AgendaPayment[] = [], filter: 'all' | 'appointments' | 'todos' | 'payments' = 'all') => buildAgenda({ today, tasks, payments, filter });

  test('groups by day, all-day first, then by time, then appointment, to-do, payment', () => {
    const v = run([
      T({ id: 1, title: 'B', startsAt: '2026-10-06T14:00' }),
      T({ id: 2, title: 'A', startsAt: '2026-10-06T09:00' }),
      T({ id: 3, title: 'Z', kind: 'action', dueAt: '2026-10-06' }),
    ], [P({ day: '2026-10-06', key: 'p1' })]);
    expect(v.days.map((d) => d.day)).toEqual(['2026-10-06']);
    expect(v.days[0].items.map((i) => i.title)).toEqual(['Z', 'Rent', 'A', 'B']);
  });

  test('an appointment known by its day only is all-day', () => {
    const v = run([T({ kind: 'appointment', dueAt: '2026-10-07' })]);
    expect(v.days[0].items[0]).toMatchObject({ day: '2026-10-07', time: null, type: 'appointment' });
  });

  test('open to-dos before today are overdue; undated ones are in noDate; done and dismissed to-dos are not listed', () => {
    const v = run([
      T({ id: 1, kind: 'action', dueAt: '2026-10-01' }),
      T({ id: 2, kind: 'action' }),
      T({ id: 3, kind: 'action', dueAt: '2026-10-08', status: 'done' }),
      T({ id: 4, kind: 'action', dueAt: '2026-10-08', status: 'dismissed' }),
    ]);
    expect(v.overdue.map((i) => i.taskId)).toEqual([1]);
    expect(v.noDate.map((i) => i.taskId)).toEqual([2]);
    expect(v.days).toEqual([]);
  });

  test('a past appointment is greyed for 7 days, then gone; dismissed ones never show', () => {
    const v = run([
      T({ id: 1, startsAt: '2026-10-02T09:00', status: 'done' }),
      T({ id: 2, startsAt: '2026-09-28T09:00', status: 'done' }),
      T({ id: 3, startsAt: '2026-09-27T09:00', status: 'done' }),
      T({ id: 4, startsAt: '2026-10-03T09:00', status: 'dismissed' }),
    ]);
    expect(v.days.flatMap((d) => d.items).map((i) => [i.taskId, i.past])).toEqual([[2, true], [1, true]]);
  });

  test('payments before today are dropped (the repo already starts at today; the engine is defensive)', () => {
    expect(run([], [P({ day: '2026-10-04' })]).days).toEqual([]);
  });

  test('the filters', () => {
    const tasks = [T({ id: 1, startsAt: '2026-10-06T09:00' }), T({ id: 2, kind: 'action', dueAt: '2026-10-06' }), T({ id: 3, kind: 'action' })];
    const pays = [P({ day: '2026-10-06' })];
    const kinds = (f: 'appointments' | 'todos' | 'payments') => { const v = run(tasks, pays, f); return [...v.overdue, ...v.days.flatMap((d) => d.items), ...v.noDate].map((i) => i.type).sort(); };
    expect(kinds('appointments')).toEqual(['appointment']);
    expect(kinds('todos')).toEqual(['todo', 'todo']);
    expect(kinds('payments')).toEqual(['payment']);
  });

  test('an action at urgency 3 is urgent', () => {
    const urgent = run([T({ id: 1, title: 'a', kind: 'action', urgency: 3 }), T({ id: 2, title: 'b', kind: 'action', urgency: 1 })]).noDate.map((i) => [i.title, i.urgent]);
    expect(urgent).toEqual([['a', true], ['b', false]]);
  });

  test('the day of an item at 23:30 on the DST end stays that day', () => {
    const v = run([T({ startsAt: '2026-10-25T23:30' })]);
    expect(v.days[0].day).toBe('2026-10-25');
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest src/engine/__tests__/agenda.test.ts`
Expected: FAIL, `Cannot find module '../agenda'`.

- [ ] **Step 3: Implement**

`src/engine/agenda.ts`:

```ts
import { addDays } from '@/lib/dateMath';

// Agenda (spec 2026-10-05 §4): pure. Plain rows in, the day groups out. Days are Amsterdam days ('YYYY-MM-DD'); times are
// Amsterdam wall-clock ('HH:mm'), like tasks.starts_at and alerts.scheduled_for.
export type AlertMode = 'none' | 'at' | '15m' | '1h' | '1d';
export type AgendaFilter = 'all' | 'appointments' | 'todos' | 'payments';
export type PaymentSource = 'fixed_cost' | 'outstanding' | 'contract_notice' | 'yearly_cost';
export type PaymentTarget = { type: 'commitment' | 'liability' | 'provision' | 'calendar'; id: number };

export const ALL_DAY_ALERT_TIME = '09:00';
export const PAST_VISIBLE_DAYS = 7;
export const HORIZON_DAYS = 90;
const LEGACY_REMINDER = '18:00';

export interface AgendaTask {
  id: number; source: 'mail' | 'manual'; kind: 'appointment' | 'action'; title: string;
  startsAt: string | null; endsAt: string | null; dueAt: string | null; dueTime: string | null; place: string | null; notes: string | null;
  alertMode: AlertMode | null; status: 'open' | 'done' | 'dismissed'; urgency: number; sender: string;
}
export interface AgendaPayment { key: string; source: PaymentSource; label: string; amountCents: number | null; day: string; target: PaymentTarget }
export interface AgendaItem {
  key: string; type: 'appointment' | 'todo' | 'payment'; sourceKind: 'mail' | 'manual' | PaymentSource;
  day: string | null; time: string | null; title: string; place: string | null; sender: string | null; amountCents: number | null;
  alertAt: string | null; done: boolean; past: boolean; urgent: boolean; taskId?: number; target?: PaymentTarget;
}
export interface AgendaView { overdue: AgendaItem[]; days: { day: string; items: AgendaItem[] }[]; noDate: AgendaItem[] }

type When = Pick<AgendaTask, 'startsAt' | 'dueAt' | 'dueTime'>;
const dayOf = (t: When): string | null => t.startsAt?.slice(0, 10) ?? t.dueAt;
const timeOf = (t: When): string | null => t.startsAt?.slice(11, 16) ?? t.dueTime;

/** 'YYYY-MM-DDTHH:mm' minus `n` minutes on the wall clock. ponytail: no DST step (the same approximation as scheduled_for); a UTC-hour table is the upgrade if a 02:30 alert on the DST night ever matters. */
export function minusMinutes(stamp: string, n: number): string {
  const d = new Date(`${stamp}:00Z`);
  d.setUTCMinutes(d.getUTCMinutes() - n);
  return d.toISOString().slice(0, 16);
}

/**
 * The instant an item alerts, or null. Typed items default to 1 h before a timed item and 09:00 on the day of an all-day one;
 * a mail item with no chosen alert keeps 18:00 the evening before an appointment (the mail pipeline's own reminder).
 * 15 min and 1 h need a time: on an all-day item they alert at 09:00 on the day.
 */
export function alertAtFor(t: Pick<AgendaTask, 'source' | 'kind' | 'startsAt' | 'dueAt' | 'dueTime' | 'alertMode'>): string | null {
  const day = dayOf(t);
  if (!day) return null;
  const time = timeOf(t);
  const mode: AlertMode | null = t.alertMode ?? (t.source === 'manual' ? (time ? '1h' : 'at') : null);
  if (mode === null) return t.kind === 'appointment' ? `${addDays(day, -1)}T${LEGACY_REMINDER}` : null;
  if (mode === 'none') return null;
  const at = `${day}T${time ?? ALL_DAY_ALERT_TIME}`;
  if (mode === 'at') return at;
  if (mode === '1d') return `${addDays(day, -1)}T${time ?? ALL_DAY_ALERT_TIME}`;
  return time ? minusMinutes(at, mode === '15m' ? 15 : 60) : at;
}

const TYPE_ORDER = { appointment: 0, todo: 1, payment: 2 } as const;
const byTime = (a: AgendaItem, b: AgendaItem) =>
  Number(!!a.time) - Number(!!b.time) || (a.time ?? '').localeCompare(b.time ?? '') || TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || a.title.localeCompare(b.title);

function taskItem(t: AgendaTask, today: string): AgendaItem | null {
  if (t.status === 'dismissed') return null;
  const type = t.kind === 'appointment' ? 'appointment' : 'todo';
  const day = dayOf(t);
  if (type === 'todo' && t.status === 'done') return null; // lives under Past
  if (type === 'appointment' && day && day < addDays(today, -PAST_VISIBLE_DAYS)) return null;
  return {
    key: `task:${t.id}`, type, sourceKind: t.source, day, time: timeOf(t), title: t.title, place: t.place, sender: t.source === 'mail' ? t.sender : null,
    amountCents: null, alertAt: alertAtFor(t), done: t.status === 'done', past: type === 'appointment' && day != null && day < today, urgent: t.urgency >= 3, taskId: t.id,
  };
}

const paymentItem = (p: AgendaPayment): AgendaItem => ({
  key: p.key, type: 'payment', sourceKind: p.source, day: p.day, time: null, title: p.label, place: null, sender: null,
  amountCents: p.amountCents, alertAt: null, done: false, past: false, urgent: false, target: p.target,
});

export function buildAgenda(i: { today: string; tasks: AgendaTask[]; payments: AgendaPayment[]; filter: AgendaFilter }): AgendaView {
  const wanted = { all: null, appointments: 'appointment', todos: 'todo', payments: 'payment' }[i.filter];
  const items = [
    ...i.tasks.map((t) => taskItem(t, i.today)),
    ...i.payments.filter((p) => p.day >= i.today).map(paymentItem),
  ].filter((x): x is AgendaItem => x !== null && (wanted === null || x.type === wanted));

  const overdue = items.filter((x) => x.type === 'todo' && x.day != null && x.day < i.today).sort((a, b) => a.day!.localeCompare(b.day!) || byTime(a, b));
  const noDate = items.filter((x) => x.day == null).sort((a, b) => a.title.localeCompare(b.title));
  const dated = items.filter((x) => x.day != null && !overdue.includes(x));
  const byDay = new Map<string, AgendaItem[]>();
  for (const x of dated) byDay.set(x.day!, [...(byDay.get(x.day!) ?? []), x]);
  const days = [...byDay].sort((a, b) => a[0].localeCompare(b[0])).map(([day, list]) => ({ day, items: list.sort(byTime) }));
  return { overdue, days, noDate };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx jest src/engine/__tests__/agenda.test.ts src/engine/__tests__/boundary.test.ts`
Expected: PASS (the boundary test confirms the engine imports nothing but `@/lib/dateMath`).

- [ ] **Step 5: Commit**

```bash
git add src/engine/agenda.ts src/engine/__tests__/agenda.test.ts
git commit -m "feat(agenda): engine for alert instants and the day groups" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Engine and repo: the payments

**Files:**
- Modify: `src/engine/occurrence.ts` (add `occurrencesBetween`)
- Create: `src/engine/agendaPayments.ts`
- Create: `src/data/repos/agenda.ts`
- Test: `src/engine/__tests__/agendaPayments.test.ts`, `src/data/repos/__tests__/agenda.test.ts`

**Interfaces:**
- Consumes: `CommitmentRow` from `@/engine/budget`; `occurrenceFrom` from `@/engine/occurrence`; `noticeDeadline` from `@/engine/contracts`; `monthlyOn`, `addDays` from `@/lib/dateMath`; `AgendaPayment` from `@/engine/agenda`.
- Produces:
  - `occurrencesBetween(c: CommitmentRow, from: string, to: string): string[]`
  - `commitmentPayments(i: { commitments: CommitmentRow[]; contracts: Map<number, { endDate: string | null; noticeDays: number | null }>; paidIds: ReadonlySet<number>; cycle: { start: string; end: string }; today: string; to: string }): AgendaPayment[]`
  - `interface LiabilityInput { id: number; label: string; dueDay: number | null; instalmentCents: number | null; balanceCents: number; schedule: { due: string; amountCents: number }[] }`, `liabilityPayments(ls: LiabilityInput[], today: string, to: string): AgendaPayment[]`
  - `interface YearlyInput { provisions: { id: number; label: string; nextDue: string | null; annualAmountCents: number }[]; events: { id: number; label: string; month: number; day: number | null; typicalAmountCents: number | null }[] }`, `yearlyPayments(y: YearlyInput, today: string, to: string): AgendaPayment[]`
  - repo: `agendaTasks(db: Db, from: string): Promise<AgendaTask[]>`, `activeCommitmentContracts(db: Db): Promise<Map<number, { endDate: string | null; noticeDays: number | null }>>`, `liabilitySchedules(db: Db): Promise<LiabilityInput[]>`, `yearlyCostRows(db: Db): Promise<YearlyInput>`

- [ ] **Step 1: Verify the C1 column names**

Run: `grep -n "endDate\|noticeDays" src/data/schema.ts | head`
Expected: the lines `endDate: text('end_date')` and `noticeDays: integer('notice_days')` inside the `commitments` table (C1 moved them there). If C1 chose other names, replace `endDate`/`noticeDays` in `activeCommitmentContracts` below and in its test; the engine takes plain values and does not change.

- [ ] **Step 2: Write the failing engine tests**

`src/engine/__tests__/agendaPayments.test.ts`:

```ts
import { commitmentPayments, liabilityPayments, yearlyPayments } from '../agendaPayments';
import { occurrencesBetween } from '../occurrence';
import type { CommitmentRow } from '../budget';

const C = (o: Partial<CommitmentRow>): CommitmentRow => ({ id: 1, label: 'Rent', amountCents: 115000, cadence: 'monthly', dueDay: 23, dueMonth: null, categoryKey: 'wonen', ...o });
const cycle = { start: '2026-09-23', end: '2026-10-22' };

test('occurrencesBetween lists every due day in a range, across the year end', () => {
  expect(occurrencesBetween(C({ dueDay: 15 }), '2026-11-20', '2027-02-20')).toEqual(['2026-12-15', '2027-01-15', '2027-02-15']);
  expect(occurrencesBetween(C({ cadence: 'yearly', dueMonth: 3, dueDay: 1 }), '2026-10-05', '2027-04-01')).toEqual(['2027-03-01']);
});

describe('commitmentPayments', () => {
  const base = { contracts: new Map(), paidIds: new Set<number>(), cycle, today: '2026-10-05', to: '2026-11-30' };
  test('lists monthly occurrences with their amount', () => {
    const p = commitmentPayments({ ...base, commitments: [C({})] });
    expect(p.map((x) => [x.day, x.amountCents, x.source])).toEqual([['2026-10-23', 115000, 'fixed_cost'], ['2026-11-23', 115000, 'fixed_cost']]);
    expect(p[0]).toMatchObject({ key: 'pay:fixed_cost:1:2026-10-23', target: { type: 'commitment', id: 1 } });
  });
  test('an occurrence already paid in this cycle is left out; the next cycle still shows', () => {
    const p = commitmentPayments({ ...base, commitments: [C({})], paidIds: new Set([1]) });
    expect(p.map((x) => x.day)).toEqual(['2026-11-23']);
  });
  test('nothing is predicted after the contract end date, and the notice date shows', () => {
    const contracts = new Map([[1, { endDate: '2026-11-01', noticeDays: 30 }]]);
    const p = commitmentPayments({ ...base, commitments: [C({})], contracts });
    expect(p.filter((x) => x.source === 'fixed_cost').map((x) => x.day)).toEqual(['2026-10-23']);
    expect(p.filter((x) => x.source === 'contract_notice')).toEqual([]); // the notice date (2 Oct) is already behind us
  });
  test('a notice date still ahead shows as a payment-free item', () => {
    const contracts = new Map([[1, { endDate: '2026-12-31', noticeDays: 60 }]]);
    const p = commitmentPayments({ ...base, commitments: [C({})], contracts });
    expect(p.find((x) => x.source === 'contract_notice')).toMatchObject({ day: '2026-11-01', amountCents: null, label: 'Rent', target: { type: 'commitment', id: 1 } });
  });
});

describe('liabilityPayments', () => {
  test('purchase schedules give the dates and sum a shared day', () => {
    const l = { id: 5, label: 'Klarna', dueDay: 6, instalmentCents: 4750, balanceCents: 9500, schedule: [{ due: '2026-10-06', amountCents: 2000 }, { due: '2026-10-06', amountCents: 2750 }, { due: '2026-09-06', amountCents: 9999 }] };
    expect(liabilityPayments([l], '2026-10-05', '2026-12-31')).toEqual([expect.objectContaining({ day: '2026-10-06', amountCents: 4750, source: 'outstanding', target: { type: 'liability', id: 5 } })]);
  });
  test('without a schedule: the due day and instalment until the balance is used up', () => {
    const l = { id: 5, label: 'Klarna', dueDay: 6, instalmentCents: 4000, balanceCents: 9000, schedule: [] };
    expect(liabilityPayments([l], '2026-10-05', '2026-12-31').map((x) => [x.day, x.amountCents])).toEqual([['2026-10-06', 4000], ['2026-11-06', 4000], ['2026-12-06', 1000]]);
  });
  test('no balance, no instalment or no due day: nothing', () => {
    expect(liabilityPayments([{ id: 1, label: 'x', dueDay: 6, instalmentCents: 4000, balanceCents: 0, schedule: [] }, { id: 2, label: 'y', dueDay: null, instalmentCents: 4000, balanceCents: 100, schedule: [] }], '2026-10-05', '2026-12-31')).toEqual([]);
  });
});

describe('yearlyPayments', () => {
  test('provisions by next due date; events by month, not when linked to a provision', () => {
    const y = {
      provisions: [{ id: 1, label: 'Wegenbelasting', nextDue: '2026-11-01', annualAmountCents: 40000 }, { id: 2, label: 'Far', nextDue: '2027-09-01', annualAmountCents: 100 }],
      events: [{ id: 7, label: 'Vakantiegeld', month: 11, day: null, typicalAmountCents: null }, { id: 8, label: 'Aangifte', month: 12, day: 31, typicalAmountCents: null }],
    };
    const p = yearlyPayments(y, '2026-10-05', '2027-01-03');
    expect(p.map((x) => [x.label, x.day, x.amountCents, x.target.type])).toEqual([
      ['Wegenbelasting', '2026-11-01', 40000, 'provision'], ['Vakantiegeld', '2026-11-01', null, 'calendar'], ['Aangifte', '2026-12-31', null, 'calendar'],
    ]);
  });
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx jest src/engine/__tests__/agendaPayments.test.ts`
Expected: FAIL, `Cannot find module '../agendaPayments'`.

- [ ] **Step 4: Implement the engine**

In `src/engine/occurrence.ts` change the first import to `import { addDays, monthlyOn } from '@/lib/dateMath';` and append:

```ts
/** Every due day of a fixed cost from `from` to `to` (inclusive), in order. */
export function occurrencesBetween(c: CommitmentRow, from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = occurrenceFrom(c, from, 1); d !== null && d <= to; d = occurrenceFrom(c, addDays(d, 1), 1)) out.push(d);
  return out;
}
```

`src/engine/agendaPayments.ts`:

```ts
import { monthlyOn } from '@/lib/dateMath';
import type { AgendaPayment } from './agenda';
import type { CommitmentRow } from './budget';
import { noticeDeadline } from './contracts';
import { occurrencesBetween } from './occurrence';

// The payment-shaped Agenda rows (spec §4): fixed costs due, contract notice dates, outstanding instalments, yearly costs. Pure.
const NOTICE_DEFAULT_DAYS = 30;

export function commitmentPayments(i: {
  commitments: CommitmentRow[]; contracts: Map<number, { endDate: string | null; noticeDays: number | null }>; paidIds: ReadonlySet<number>;
  cycle: { start: string; end: string }; today: string; to: string;
}): AgendaPayment[] {
  const out: AgendaPayment[] = [];
  for (const c of i.commitments) {
    const contract = i.contracts.get(c.id);
    for (const day of occurrencesBetween(c, i.today, i.to)) {
      if (contract?.endDate && day > contract.endDate) break; // a fixed cost past its contract end is not predicted
      if (i.paidIds.has(c.id) && day >= i.cycle.start && day <= i.cycle.end) continue; // already paid this period
      out.push({ key: `pay:fixed_cost:${c.id}:${day}`, source: 'fixed_cost', label: c.label, amountCents: c.amountCents, day, target: { type: 'commitment', id: c.id } });
    }
    if (contract?.endDate) {
      const day = noticeDeadline(contract.endDate, contract.noticeDays ?? NOTICE_DEFAULT_DAYS);
      if (day >= i.today && day <= i.to) out.push({ key: `pay:contract_notice:${c.id}:${day}`, source: 'contract_notice', label: c.label, amountCents: null, day, target: { type: 'commitment', id: c.id } });
    }
  }
  return out;
}

export interface LiabilityInput { id: number; label: string; dueDay: number | null; instalmentCents: number | null; balanceCents: number; schedule: { due: string; amountCents: number }[] }

export function liabilityPayments(ls: LiabilityInput[], today: string, to: string): AgendaPayment[] {
  const out: AgendaPayment[] = [];
  const push = (l: LiabilityInput, day: string, amountCents: number) =>
    out.push({ key: `pay:outstanding:${l.id}:${day}`, source: 'outstanding', label: l.label, amountCents, day, target: { type: 'liability', id: l.id } });
  for (const l of ls) {
    if (l.schedule.some((s) => s.due >= today)) { // the purchases carry their own dates
      const byDay = new Map<string, number>();
      for (const s of l.schedule) if (s.due >= today && s.due <= to) byDay.set(s.due, (byDay.get(s.due) ?? 0) + s.amountCents);
      for (const [day, cents] of [...byDay].sort((a, b) => a[0].localeCompare(b[0]))) push(l, day, cents);
      continue;
    }
    if (!l.dueDay || !l.instalmentCents || l.balanceCents <= 0) continue;
    let left = l.balanceCents;
    let [y, m] = today.split('-').map(Number);
    for (let day = monthlyOn(y, m, l.dueDay); day <= to && left > 0; ) {
      if (day >= today) { const cents = Math.min(l.instalmentCents, left); push(l, day, cents); left -= cents; }
      m = m === 12 ? 1 : m + 1;
      if (m === 1) y++;
      day = monthlyOn(y, m, l.dueDay);
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

export interface YearlyInput {
  provisions: { id: number; label: string; nextDue: string | null; annualAmountCents: number }[];
  events: { id: number; label: string; month: number; day: number | null; typicalAmountCents: number | null }[];
}

export function yearlyPayments(y: YearlyInput, today: string, to: string): AgendaPayment[] {
  const out: AgendaPayment[] = [];
  for (const p of y.provisions) {
    if (p.nextDue && p.nextDue >= today && p.nextDue <= to) out.push({ key: `pay:yearly_cost:p${p.id}:${p.nextDue}`, source: 'yearly_cost', label: p.label, amountCents: p.annualAmountCents, day: p.nextDue, target: { type: 'provision', id: p.id } });
  }
  const year = Number(today.slice(0, 4));
  for (const e of y.events) {
    for (const yr of [year, year + 1]) {
      const day = monthlyOn(yr, e.month, e.day ?? 1);
      if (day >= today && day <= to) out.push({ key: `pay:yearly_cost:e${e.id}:${day}`, source: 'yearly_cost', label: e.label, amountCents: e.typicalAmountCents, day, target: { type: 'calendar', id: e.id } });
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.label.localeCompare(b.label));
}

```

- [ ] **Step 5: Run to verify the engine tests pass**

Run: `npx jest src/engine/__tests__/agendaPayments.test.ts src/engine/__tests__/boundary.test.ts`
Expected: PASS.

- [ ] **Step 6: Write the failing repo test**

`src/data/repos/__tests__/agenda.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { calendarEvents, categories, commitments, liabilities, liabilityPurchases, provisions, tasks } from '@/data/schema';
import { activeCommitmentContracts, agendaTasks, liabilitySchedules, yearlyCostRows } from '../agenda';

const base = { source: 'manual', sender: '', confidence: 1, createdAt: '2026-10-05T00:00:00Z' } as const;

test('agendaTasks: open items, plus appointments done within the grey window; never dismissed or old done ones', async () => {
  const { db } = makeTestDb();
  await db.insert(tasks).values([
    { ...base, kind: 'appointment', title: 'open', startsAt: '2026-10-06T09:00' },
    { ...base, kind: 'appointment', title: 'recent done', startsAt: '2026-10-02T09:00', status: 'done' },
    { ...base, kind: 'appointment', title: 'old done', startsAt: '2026-09-01T09:00', status: 'done' },
    { ...base, kind: 'action', title: 'ticked', dueAt: '2026-10-03', status: 'done' },
    { ...base, kind: 'action', title: 'gone', dueAt: '2026-10-06', status: 'dismissed' },
    { ...base, kind: 'action', title: 'undated' },
  ]);
  const rows = await agendaTasks(db, '2026-09-28');
  expect(rows.map((r) => r.title).sort()).toEqual(['open', 'recent done', 'undated']);
  expect(rows.find((r) => r.title === 'open')).toMatchObject({ alertMode: null, dueTime: null, notes: null, status: 'open' });
});

test('activeCommitmentContracts, liabilitySchedules and yearlyCostRows read the plan tables', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [cat] = await db.select().from(categories).limit(1);
  const [c] = await db.insert(commitments).values({ label: 'Energie', amountCents: 14500, cadence: 'monthly', dueDay: 1, categoryId: cat.id, confirmed: 1, active: 1, endDate: '2026-12-31', noticeDays: 30 }).returning({ id: commitments.id });
  expect((await activeCommitmentContracts(db)).get(c.id)).toEqual({ endDate: '2026-12-31', noticeDays: 30 });

  const [l] = await db.insert(liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: 9000, currentBalanceCents: 9000, instalmentCents: 3000, dueDay: 6, active: 1, updatedAt: 'x' }).returning({ id: liabilities.id });
  await db.insert(liabilityPurchases).values({ liabilityId: l.id, merchant: 'Zalando', amountCents: 9000, plan: 'in_3', firstDue: '2026-10-06', instalments: 3, remainingCents: 9000, source: 'mail', scheduleJson: JSON.stringify([{ due: '2026-10-06', amountCents: 3000 }]), purchasedAt: '2026-09-06', createdAt: 'x' } as never);
  expect(await liabilitySchedules(db)).toEqual([{ id: l.id, label: 'Klarna', dueDay: 6, instalmentCents: 3000, balanceCents: 9000, schedule: [{ due: '2026-10-06', amountCents: 3000 }] }]);

  await db.insert(provisions).values({ label: 'Wegenbelasting', annualAmountCents: 40000, monthlySetAsideCents: 3333, nextDue: '2026-11-01', categoryId: cat.id, active: 1, kind: 'kosten' });
  await db.insert(calendarEvents).values([{ label: 'Vakantiegeld', month: 5, kind: 'income' }, { label: 'Aangifte', month: 3, day: 31, kind: 'admin' }]);
  const y = await yearlyCostRows(db);
  expect(y.provisions).toEqual([expect.objectContaining({ label: 'Wegenbelasting', nextDue: '2026-11-01', annualAmountCents: 40000 })]);
  expect(y.events.map((e) => e.label)).toEqual(['Aangifte']); // income events are not costs
});
```

If the `liabilityPurchases` insert needs other not-null columns, add them from the table definition (`grep -n "export const liabilityPurchases" -A18 src/data/schema.ts`); the test inserts only the ones the engine reads.

- [ ] **Step 7: Run to verify it fails**

Run: `npx jest src/data/repos/__tests__/agenda.test.ts`
Expected: FAIL, `Cannot find module '../agenda'`.

- [ ] **Step 8: Implement the repo**

`src/data/repos/agenda.ts`:

```ts
import { and, eq, gte, inArray, isNull, notInArray, or, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { calendarEvents, commitments, liabilities, liabilityPurchases, provisions, tasks } from '../schema';
import type { AgendaTask } from '@/engine/agenda';
import type { LiabilityInput, YearlyInput } from '@/engine/agendaPayments';

// Agenda reads (spec §4). One statement per source; the engine does the dating.
const day = sql<string | null>`coalesce(substr(${tasks.startsAt}, 1, 10), ${tasks.dueAt})`;

/** Open items, and appointments done on or after `from` (the grey window). Dismissed items never. */
export async function agendaTasks(db: Db, from: string): Promise<AgendaTask[]> {
  const rows = await db.select().from(tasks)
    .where(or(eq(tasks.status, 'open'), and(eq(tasks.status, 'done'), eq(tasks.kind, 'appointment'), gte(day, from))));
  return rows.map((r) => ({
    id: r.id, source: r.source, kind: r.kind, title: r.title, startsAt: r.startsAt, endsAt: r.endsAt, dueAt: r.dueAt, dueTime: r.dueTime, place: r.place,
    notes: r.notes, alertMode: r.alertMode, status: r.status, urgency: r.urgency, sender: r.sender,
  }));
}

/** The optional contract end date and notice period of every active fixed cost that has an end date. */
export async function activeCommitmentContracts(db: Db): Promise<Map<number, { endDate: string | null; noticeDays: number | null }>> {
  const rows = await db.select({ id: commitments.id, endDate: commitments.endDate, noticeDays: commitments.noticeDays }).from(commitments)
    .where(and(eq(commitments.active, 1), eq(commitments.confirmed, 1)));
  return new Map(rows.filter((r) => r.endDate != null).map((r) => [r.id, { endDate: r.endDate, noticeDays: r.noticeDays }]));
}

/** Active outstanding items with the dates their purchases carry. */
export async function liabilitySchedules(db: Db): Promise<LiabilityInput[]> {
  const rows = await db.select().from(liabilities).where(eq(liabilities.active, 1));
  if (!rows.length) return [];
  const bought = await db.select({ liabilityId: liabilityPurchases.liabilityId, scheduleJson: liabilityPurchases.scheduleJson }).from(liabilityPurchases)
    .where(inArray(liabilityPurchases.liabilityId, rows.map((r) => r.id)));
  return rows.map((l) => ({
    id: l.id, label: l.label, dueDay: l.dueDay, instalmentCents: l.instalmentCents, balanceCents: l.currentBalanceCents,
    schedule: bought.filter((b) => b.liabilityId === l.id).flatMap((b) => (b.scheduleJson ? (JSON.parse(b.scheduleJson) as { due: string; amountCents: number }[]) : [])),
  }));
}

/** Provisions with a next due date (until C6 folds them into fixed costs) and cost or admin calendar events with no provision. */
export async function yearlyCostRows(db: Db): Promise<YearlyInput> {
  const p = await db.select({ id: provisions.id, label: provisions.label, nextDue: provisions.nextDue, annualAmountCents: provisions.annualAmountCents }).from(provisions)
    .where(and(eq(provisions.active, 1), notInArray(provisions.kind, ['inkomen'])));
  const e = await db.select({ id: calendarEvents.id, label: calendarEvents.label, month: calendarEvents.month, day: calendarEvents.day, typicalAmountCents: calendarEvents.typicalAmountCents }).from(calendarEvents)
    .where(and(isNull(calendarEvents.provisionId), inArray(calendarEvents.kind, ['cost', 'admin'])));
  return { provisions: p, events: e };
}
```

- [ ] **Step 9: Run to verify it passes, and the layering test**

Run: `npx jest src/data/repos/__tests__/agenda.test.ts src/data/repos/__tests__/layering.test.ts`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add src/engine src/data/repos/agenda.ts src/data/repos/__tests__/agenda.test.ts
git commit -m "feat(agenda): payment occurrences (fixed costs, notice dates, instalments, yearly costs) and their reads" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Loader

**Files:**
- Create: `src/services/agenda/load.ts`
- Test: `src/services/agenda/__tests__/load.test.ts`

**Interfaces:**
- Consumes: `agendaTasks`, `activeCommitmentContracts`, `liabilitySchedules`, `yearlyCostRows` (Task 4); `commitmentPayments`, `liabilityPayments`, `yearlyPayments`; `currentCycle`, `loadCycleInputs` from `@/data/repos/engineInputs`; `amsterdamDay` from `@/lib/dates`; `addDays`.
- Produces: `loadAgenda(db: Db, now: Date): Promise<{ today: string; tasks: AgendaTask[]; payments: AgendaPayment[] }>`

- [ ] **Step 1: Write the failing test**

`src/services/agenda/__tests__/load.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { categories, commitments, tasks } from '@/data/schema';
import { setSetting } from '@/data/repos/settings';
import { loadAgenda } from '../load';

const NOW = new Date('2026-10-05T10:00:00+02:00');

test('loads tasks and the payments of the next 90 days, with your share and without what is paid', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 25);
  const [cat] = await db.select().from(categories).limit(1);
  await db.insert(commitments).values({ label: 'Rent', amountCents: 115000, cadence: 'monthly', dueDay: 1, categoryId: cat.id, confirmed: 1, active: 1 });
  await db.insert(tasks).values({ source: 'manual', kind: 'action', title: 'Call', sender: '', confidence: 1, createdAt: NOW.toISOString(), dueAt: '2026-10-07' });
  const r = await loadAgenda(db, NOW);
  expect(r.today).toBe('2026-10-05');
  expect(r.tasks.map((t) => t.title)).toEqual(['Call']);
  expect(r.payments.map((p) => [p.label, p.day])).toEqual([['Rent', '2026-11-01'], ['Rent', '2026-12-01'], ['Rent', '2027-01-01']]);
});
```

(Rent is due on the 1st: 1 Oct is before today, so the next are 1 Nov, 1 Dec and 1 Jan, which is exactly 88 days ahead.)

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest src/services/agenda/__tests__/load.test.ts`
Expected: FAIL, `Cannot find module '../load'`.

- [ ] **Step 3: Implement**

`src/services/agenda/load.ts`:

```ts
import type { Db } from '@/data/db';
import { activeCommitmentContracts, agendaTasks, liabilitySchedules, yearlyCostRows } from '@/data/repos/agenda';
import { currentCycle, loadCycleInputs } from '@/data/repos/engineInputs';
import { HORIZON_DAYS, PAST_VISIBLE_DAYS, type AgendaPayment, type AgendaTask } from '@/engine/agenda';
import { commitmentPayments, liabilityPayments, yearlyPayments } from '@/engine/agendaPayments';
import { addDays, amsterdamDay } from '@/lib/dateMath';

/**
 * Everything the Agenda is built from, for `now`: the tasks, and the payments of the next HORIZON_DAYS. The fixed costs are the
 * cycle engine's own inputs, so a shared one shows your share and one already paid this period is left out.
 */
export async function loadAgenda(db: Db, now: Date): Promise<{ today: string; tasks: AgendaTask[]; payments: AgendaPayment[] }> {
  const today = amsterdamDay(now);
  const to = addDays(today, HORIZON_DAYS);
  const { cycle } = await currentCycle(db, now);
  const [tasks, inputs, contracts, liabilities, yearly] = await Promise.all([
    agendaTasks(db, addDays(today, -PAST_VISIBLE_DAYS)),
    loadCycleInputs(db, cycle),
    activeCommitmentContracts(db),
    liabilitySchedules(db),
    yearlyCostRows(db),
  ]);
  const payments = [
    ...commitmentPayments({ commitments: inputs.commitments, contracts, paidIds: new Set(inputs.paidCommitmentIds), cycle, today, to }),
    ...liabilityPayments(liabilities, today, to),
    ...yearlyPayments(yearly, today, to),
  ];
  return { today, tasks, payments };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx jest src/services/agenda/__tests__/load.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/services/agenda
git commit -m "feat(agenda): loader over the engine inputs" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Task writes: typed add, edit, delete, and the owner's edit wins

**Files:**
- Modify: `src/data/repos/tasks.ts` (`shareManual`, `addManualTask`, new `editTask`, `deleteTask`)
- Modify: `src/integrations/mail/sync.ts:406-424` (skip an owner-edited task)
- Test: `src/data/repos/__tests__/tasksAgenda.test.ts`, `src/integrations/mail/__tests__/syncOwnerEdit.test.ts`

**Interfaces:**
- Consumes: `recordLocalChange` (existing), `AlertMode` from `@/engine/agenda`.
- Produces:
  - `interface ManualTaskInput { kind: 'appointment' | 'action'; title: string; summary?: string | null; startsAt?: string | null; endsAt?: string | null; dueAt?: string | null; dueTime?: string | null; place?: string | null; notes?: string | null; alertMode?: AlertMode | null }`
  - `addManualTask(db: Db, t: ManualTaskInput, now: Date): Promise<number>` (replaces the old inline type; existing callers still compile)
  - `editTask(db: Db, id: number, patch: Partial<Pick<ManualTaskInput, 'kind' | 'title' | 'startsAt' | 'endsAt' | 'dueAt' | 'dueTime' | 'place' | 'notes' | 'alertMode'>>, now: Date): Promise<void>` — sets `owner_edited = 1` for a mail task
  - `deleteTask(db: Db, id: number, now: Date): Promise<void>` — a typed item is removed (shared as deleted); a mail item becomes `dismissed` with `owner_edited = 1`

- [ ] **Step 1: Write the failing repo tests**

`src/data/repos/__tests__/tasksAgenda.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { tasks } from '@/data/schema';
import { eq } from 'drizzle-orm';
import { addManualTask, deleteTask, editTask, getTask, insertTask } from '../tasks';

const NOW = new Date('2026-10-05T08:00:00Z');
const mailTask = { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Tandarts', sender: 'praktijk@tandarts.nl', startsAt: '2026-10-08T10:30', endsAt: null, dueAt: null, place: 'Centrum', urgency: 0, confidence: 0.9, needsCheck: 0, change: null, createdAt: NOW.toISOString(), sourceRef: 'ref-1' } as const;

test('a typed item keeps its time, notes and alert', async () => {
  const { db } = makeTestDb();
  const id = await addManualTask(db, { kind: 'action', title: 'Call the bank', dueAt: '2026-10-08', dueTime: '17:00', notes: 'ask about the card', alertMode: '15m' }, NOW);
  expect(await getTask(db, id)).toMatchObject({ source: 'manual', kind: 'action', dueAt: '2026-10-08', dueTime: '17:00', notes: 'ask about the card', alertMode: '15m', ownerEdited: 0 });
});

test('editing a typed item changes its fields and does not flag it owner-edited', async () => {
  const { db } = makeTestDb();
  const id = await addManualTask(db, { kind: 'appointment', title: 'a', startsAt: '2026-10-08T10:00' }, NOW);
  await editTask(db, id, { title: 'b', startsAt: '2026-10-09T11:00', alertMode: '1d' }, NOW);
  expect(await getTask(db, id)).toMatchObject({ title: 'b', startsAt: '2026-10-09T11:00', alertMode: '1d', ownerEdited: 0 });
});

test('editing a mail item marks it owner-edited', async () => {
  const { db } = makeTestDb();
  const id = (await insertTask(db, { ...mailTask }))!;
  await editTask(db, id, { place: 'Home' }, NOW);
  expect(await getTask(db, id)).toMatchObject({ place: 'Home', ownerEdited: 1, source: 'mail' });
});

test('deleting a typed item removes the row; deleting a mail item keeps a dismissed tombstone with its source reference', async () => {
  const { db } = makeTestDb();
  const typed = await addManualTask(db, { kind: 'action', title: 'x' }, NOW);
  await deleteTask(db, typed, NOW);
  expect(await getTask(db, typed)).toBeNull();

  const mail = (await insertTask(db, { ...mailTask }))!;
  await deleteTask(db, mail, NOW);
  const row = (await db.select().from(tasks).where(eq(tasks.id, mail)))[0];
  expect(row).toMatchObject({ status: 'dismissed', ownerEdited: 1, sourceRef: 'ref-1' });
  expect(await insertTask(db, { ...mailTask })).toBeNull(); // the same mail does not add it again
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest src/data/repos/__tests__/tasksAgenda.test.ts`
Expected: FAIL (`editTask` / `deleteTask` are not exported; `dueTime` is not accepted).

- [ ] **Step 3: Implement the repo writes**

In `src/data/repos/tasks.ts`:

1. Add `import type { AlertMode } from '@/engine/agenda';` next to the other imports.
2. Widen `shareManual`'s `change` parameter to `Record<string, unknown> | 'created' | 'deleted'`; the body is unchanged because it already skips non-objects for the allowlist check (`'deleted'` goes straight to `recordLocalChange`).
3. Replace `addManualTask` with:

```ts
export interface ManualTaskInput {
  kind: 'appointment' | 'action'; title: string; summary?: string | null; startsAt?: string | null; endsAt?: string | null; dueAt?: string | null;
  dueTime?: string | null; place?: string | null; notes?: string | null; alertMode?: AlertMode | null;
}

/** A to-do or appointment the owner typed (no mail behind it, sender ''): the only kind that can be shared. */
export async function addManualTask(db: Db, t: ManualTaskInput, now: Date): Promise<number> {
  const at = now.toISOString();
  const [row] = await db.insert(tasks).values({
    source: 'manual', mailMessageId: null, sender: '', confidence: 1, needsCheck: 0, urgency: 0, sourceRef: null,
    kind: t.kind, title: t.title, summary: t.summary ?? null, startsAt: t.startsAt ?? null, endsAt: t.endsAt ?? null, dueAt: t.dueAt ?? null,
    dueTime: t.dueTime ?? null, place: t.place ?? null, notes: t.notes ?? null, alertMode: t.alertMode ?? null,
    createdAt: at, updatedAt: at,
  }).returning({ id: tasks.id });
  await shareManual(db, row.id, 'created', now);
  return row.id;
}

/** The owner's edit of an item's own fields. A mail item is flagged owner-edited, so a later mail does not overwrite it. */
export async function editTask(db: Db, id: number, patch: Partial<Pick<ManualTaskInput, 'kind' | 'title' | 'startsAt' | 'endsAt' | 'dueAt' | 'dueTime' | 'place' | 'notes' | 'alertMode'>>, now: Date): Promise<void> {
  const [t] = await db.select({ source: tasks.source }).from(tasks).where(eq(tasks.id, id)).limit(1);
  if (!t) return;
  await db.update(tasks).set({ ...patch, ...(t.source === 'mail' ? { ownerEdited: 1 } : {}), updatedAt: now.toISOString() }).where(eq(tasks.id, id));
  await shareManual(db, id, patch, now); // alertMode is not in the allowlist: onlyShareable drops it
}

/** Delete: a typed item is removed (and the removal is shared); a mail item stays as a dismissed tombstone, so its source reference keeps the mail from adding it again. */
export async function deleteTask(db: Db, id: number, now: Date): Promise<void> {
  const [t] = await db.select({ source: tasks.source }).from(tasks).where(eq(tasks.id, id)).limit(1);
  if (!t) return;
  if (t.source === 'manual') {
    await shareManual(db, id, 'deleted', now); // before the delete: the share link is still readable
    await db.delete(tasks).where(eq(tasks.id, id));
    return;
  }
  await db.update(tasks).set({ status: 'dismissed', ownerEdited: 1, updatedAt: now.toISOString() }).where(eq(tasks.id, id));
}
```

- [ ] **Step 4: Run to verify the repo tests pass**

Run: `npx jest src/data/repos/__tests__/tasksAgenda.test.ts src/data/repos/__tests__/tasks.test.ts src/sharing`
Expected: PASS (existing callers of `addManualTask` pass fewer fields and still compile).

- [ ] **Step 5: Write the failing mail-step test**

`src/integrations/mail/__tests__/syncOwnerEdit.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { editTask, getTask, insertTask } from '@/data/repos/tasks';
import { refreshOrMove } from '../sync';

const NOW = new Date('2026-10-05T08:00:00Z');
const row = { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Tandarts', sender: 'praktijk@tandarts.nl', startsAt: '2026-10-08T10:30', endsAt: null, dueAt: null, place: 'Centrum', urgency: 0, confidence: 0.9, needsCheck: 0, change: null, createdAt: NOW.toISOString(), sourceRef: 'ref-1' } as const;

test('a later mail changes nothing on a task the owner edited', async () => {
  const { db } = makeTestDb();
  const id = (await insertTask(db, { ...row }))!;
  await editTask(db, id, { startsAt: '2026-10-09T09:00' }, NOW);
  const task = (await getTask(db, id))!;
  await refreshOrMove(db, task, { startsAt: '2026-10-08T11:00', place: 'Elsewhere' }, 'refresh');
  expect(await getTask(db, id)).toMatchObject({ startsAt: '2026-10-09T09:00', place: 'Centrum', change: null });
});

test('a mail task the owner has not edited is still refreshed', async () => {
  const { db } = makeTestDb();
  const id = (await insertTask(db, { ...row }))!;
  await refreshOrMove(db, (await getTask(db, id))!, { startsAt: '2026-10-08T11:00', place: 'Elsewhere' }, 'refresh');
  expect(await getTask(db, id)).toMatchObject({ startsAt: '2026-10-08T11:00', place: 'Elsewhere' });
});
```

- [ ] **Step 6: Run to verify it fails**

Run: `npx jest src/integrations/mail/__tests__/syncOwnerEdit.test.ts`
Expected: FAIL, `refreshOrMove is not a function`.

- [ ] **Step 7: Implement the guard**

In `src/integrations/mail/sync.ts`, add above `saveTask` (the function is exported so the test reaches the one decision, without running a whole mail step):

```ts
/**
 * The one place a later mail changes an existing task (a reminder refreshes it, a change moves it). A task the owner edited is
 * left exactly as the owner made it: their edit wins (spec §4).
 */
export async function refreshOrMove(db: Db, task: TaskRow, patch: Partial<TaskRow>, _why: 'refresh' | 'move'): Promise<boolean> {
  if (task.ownerEdited) return false;
  if (Object.keys(patch).length) await updateTask(db, task.id, patch);
  return true;
}
```

and in `saveTask` replace the two `updateTask` calls:

```ts
    if (same) {
      await refreshOrMove(db, same, refreshed(same, x), 'refresh');
      return same.id;
    }
```
```ts
    if (target) {
      const moved = x && change === 'changed' ? movedTo(target, x) : {};
      await refreshOrMove(db, target, { change, ...moved, summary: x?.summary ?? target.summary, needsCheck: want.needsCheck ? 1 : target.needsCheck }, 'move');
      return target.id;
    }
```

(The `if (Object.keys(patch).length)` check that used to wrap the first call now lives in `refreshOrMove`. The function still returns the task id, so `onTask` re-evaluates alerts, which Task 7 makes idempotent.)

- [ ] **Step 8: Run to verify it passes**

Run: `npx jest src/integrations/mail`
Expected: PASS, including the existing mail sync tests.

- [ ] **Step 9: Commit**

```bash
git add src/data/repos/tasks.ts src/data/repos/__tests__/tasksAgenda.test.ts src/integrations/mail
git commit -m "feat(agenda): typed add, edit and delete; the owner's edit wins over a later mail" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Alerts and local notifications

**Files:**
- Modify: `src/services/alerts/types.ts:15`, `src/services/alerts/rules.ts:83-84`, `src/services/alerts/copy.ts` (case at line 109), `src/services/notifications/settings.ts` (the `GROUP` map), `src/services/notifications/plan.ts` (`PRIORITY`), `src/services/alerts/tasks.ts`
- Test: `src/services/alerts/__tests__/agendaAlerts.test.ts`

**Interfaces:**
- Consumes: `alertAtFor` (Task 3), `raiseAlert`, `dropPendingAlerts` (existing).
- Produces: alert kind `'agenda_alert'`, dedupe key `agenda_alert:<taskId>:<alertAt>`; payload `{ taskId, title, kind, startsAt, dueAt, dueTime, place, sender }`; route `/agenda?item=<taskId>`; `dropTaskAlerts` also removes pending `agenda_alert:<id>:` rows; `alertsForTask` raises `agenda_alert` for a typed item (or a mail item with a chosen alert) when its alert instant is in the future.

- [ ] **Step 1: Read the two maps this task extends**

Run: `sed -n 1,28p src/services/notifications/settings.ts`
Expected: a `KindGroup` union and a `GROUP: Partial<Record<AlertKind, KindGroup>>` map. The new kind joins the group the appointment reminders use. If `appointment_soon` is not in the map (it is inbox-only today), `agenda_alert` is also left out of it: the alert is then governed by the quiet hours and the OS permission only, which is what the spec asks ("through the existing alert pipeline and quiet hours").

- [ ] **Step 2: Write the failing tests**

`src/services/alerts/__tests__/agendaAlerts.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { alerts } from '@/data/schema';
import { addManualTask, editTask, getTask, insertTask } from '@/data/repos/tasks';
import { alertsForTask, dropTaskAlerts } from '../tasks';
import { alertCopy } from '../copy';

const NOW = new Date('2026-10-05T08:00:00Z'); // 10:00 Amsterdam
const rows = async (db: Awaited<ReturnType<typeof makeTestDb>>['db']) => db.select().from(alerts);

test('a typed timed item raises one agenda_alert 1 h before, scheduled on the wall clock, routed to the Agenda', async () => {
  const { db } = makeTestDb();
  const id = await addManualTask(db, { kind: 'appointment', title: 'Dentist', startsAt: '2026-10-08T10:30' }, NOW);
  await alertsForTask(db, (await getTask(db, id))!, NOW);
  const [a] = await rows(db);
  expect(a).toMatchObject({ kind: 'agenda_alert', dedupeKey: `agenda_alert:${id}:2026-10-08T09:30`, scheduledFor: '2026-10-08T09:30:00' });
  expect(JSON.parse(a.payloadJson).route).toBe(`/agenda?item=${id}`);
});

test('moving the item moves the alert: the pending one is dropped and a new one raised', async () => {
  const { db } = makeTestDb();
  const id = await addManualTask(db, { kind: 'appointment', title: 'Dentist', startsAt: '2026-10-08T10:30' }, NOW);
  await alertsForTask(db, (await getTask(db, id))!, NOW);
  await editTask(db, id, { startsAt: '2026-10-09T10:30' }, NOW);
  await alertsForTask(db, (await getTask(db, id))!, NOW);
  expect((await rows(db)).map((a) => a.scheduledFor)).toEqual(['2026-10-09T09:30:00']);
});

test('none, done, and an alert already in the past raise nothing', async () => {
  const { db } = makeTestDb();
  const none = await addManualTask(db, { kind: 'appointment', title: 'a', startsAt: '2026-10-08T10:30', alertMode: 'none' }, NOW);
  const past = await addManualTask(db, { kind: 'appointment', title: 'b', startsAt: '2026-10-05T10:30' }, NOW); // 09:30 has passed
  await alertsForTask(db, (await getTask(db, none))!, NOW);
  await alertsForTask(db, (await getTask(db, past))!, NOW);
  expect(await rows(db)).toEqual([]);
});

test('dropTaskAlerts removes the pending agenda alert', async () => {
  const { db } = makeTestDb();
  const id = await addManualTask(db, { kind: 'action', title: 'Call', dueAt: '2026-10-08' }, NOW);
  await alertsForTask(db, (await getTask(db, id))!, NOW);
  expect((await rows(db)).length).toBe(1);
  await dropTaskAlerts(db, id, NOW);
  expect(await rows(db)).toEqual([]);
});

test('a mail appointment keeps appointment_soon until the owner picks an alert, then agenda_alert replaces it', async () => {
  const { db } = makeTestDb();
  const id = (await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Tandarts', sender: 'p@t.nl', startsAt: '2026-10-12T10:30', endsAt: null, dueAt: null, place: null, urgency: 0, confidence: 0.9, needsCheck: 0, change: null, createdAt: NOW.toISOString(), sourceRef: 'r' }))!;
  await alertsForTask(db, (await getTask(db, id))!, NOW);
  expect((await rows(db)).map((a) => a.kind)).toEqual(['appointment_soon']);
  await editTask(db, id, { alertMode: '1h' }, NOW);
  await alertsForTask(db, (await getTask(db, id))!, NOW);
  expect((await rows(db)).map((a) => a.kind)).toEqual(['agenda_alert']);
});

test('the notification copy is the title and the time, never the notes', () => {
  const copy = alertCopy('agenda_alert', { taskId: 1, title: 'Dentist', kind: 'appointment', startsAt: '2026-10-08T10:30', dueAt: null, dueTime: null, place: 'Centrum', sender: '' }, 'en');
  expect(copy.title).toBe('Dentist');
  expect(copy.body).toContain('10:30');
  expect(copy.body).toContain('Centrum');
});
```

- [ ] **Step 3: Run to verify they fail**

Run: `npx jest src/services/alerts/__tests__/agendaAlerts.test.ts`
Expected: FAIL (`'agenda_alert'` is not an `AlertKind`; no alert raised).

- [ ] **Step 4: Implement**

`src/services/alerts/types.ts`: change the mail-triage line to `| 'task_urgent' | 'appointment_soon' | 'agenda_alert'`.

`src/services/alerts/rules.ts`: after `appointment_soon: () => [],` add `agenda_alert: () => [],`.

`src/services/notifications/plan.ts`: add `'agenda_alert'` to `PRIORITY` after `'wish_decide'` (a to-do you set an alert on outranks the weekly review).

`src/services/alerts/copy.ts`: in the `switch`, before the `task_urgent` cases add:

```ts
    case 'agenda_alert': {
      // Title: the item as the owner typed or read it. Body: when and where (never the notes).
      const startsAt = typeof p.startsAt === 'string' && p.startsAt.length >= 16 ? p.startsAt : null;
      const day = startsAt?.slice(0, 10) ?? (typeof p.dueAt === 'string' ? p.dueAt : null);
      const time = startsAt?.slice(11, 16) ?? (typeof p.dueTime === 'string' ? p.dueTime : null);
      const when = day ? (time ? c.taskWhen(`${c.weekdayOf(day, 'en')} ${rawDayMonth(day)}`, time, lang) : c.taskOn(`${c.weekdayOf(day, 'en')} ${rawDayMonth(day)}`, lang)) : '';
      const place = typeof p.place === 'string' && p.place ? ` · ${p.place}` : '';
      return { title: taskTitleOf(p, lang), body: `${when}${place}`, action: null };
    }
```

(`c` is the compose module the neighbouring cases use; `taskWhen` and `taskOn` already exist there and take `(dayWord, time|…, lang)`. Run `grep -n "export const taskWhen\|export const taskOn" src/i18n/compose.ts` — Expected: both found. If `taskTitleOf` falls back to the sender's name for an empty title, that is acceptable for a typed item because a typed title is never empty.)

`src/services/alerts/tasks.ts`:

1. Imports: add `import { alertAtFor } from '@/engine/agenda';`.
2. `dropTaskAlerts` becomes:

```ts
export async function dropTaskAlerts(db: Db, taskId: number, now: Date): Promise<void> {
  await dropPendingAlerts(db, `appointment_soon:${taskId}:`, now);
  await dropPendingAlerts(db, `agenda_alert:${taskId}:`, now);
}
```

3. In `alertsForTask`, right after `const payload = payloadOf(task);` insert:

```ts
  // Agenda alert (spec §4): a typed item always, a mail item once the owner picked an alert. Replaces appointment_soon.
  if (task.source === 'manual' || task.alertMode !== null) {
    const at = alertAtFor(task);
    if (at && `${at}:00` > `${amsterdamStamp(now)}:00`) {
      await raiseAlert(db, {
        kind: 'agenda_alert', dedupeKey: `agenda_alert:${task.id}:${at}`, severity: 'info',
        payload: { ...payload, dueTime: task.dueTime, place: task.place }, scheduleAt: `${at}:00`, route: `/agenda?item=${task.id}`,
      }, now);
    }
    return;
  }
```

and change `const route = '/todo';` to `const route = '/agenda';` (the mail alerts open the Agenda).

(`payloadOf` already carries `taskId, title, sender, startsAt, kind`, and `dueAt` for a day-only appointment; for a to-do `dueAt` is not in `payloadOf`, so extend `payloadOf` by adding `dueAt: t.dueAt` for every task: change its body to `({ taskId: t.id, title: t.title, sender: t.sender, startsAt: t.startsAt, dueAt: t.dueAt, kind: t.kind })`. The existing day-only spread becomes redundant; delete it. Run the existing `src/services/alerts/__tests__/tasks*.test.ts` after this edit; the day-only copy test still passes because `dueAt` is still present for that case.)

- [ ] **Step 5: Run to verify they pass**

Run: `npx jest src/services/alerts src/services/notifications`
Expected: PASS, including the old task alert tests and the notification plan tests.

- [ ] **Step 6: Commit**

```bash
git add src/services
git commit -m "feat(agenda): agenda_alert through the existing alert pipeline" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Query keys, rows and hook

**Files:**
- Modify: `src/hooks/queryKeys.ts` (`QUERY_READS`, `WRITE_AREAS`)
- Create: `src/hooks/agendaRows.ts`, `src/hooks/useAgenda.ts`, `src/screens/agendaRoutes.ts`
- Test: `src/hooks/__tests__/agendaRows.test.ts`, `src/hooks/__tests__/queryKeys.test.ts` (existing; extended), `src/hooks/__tests__/hooks.perf.test.ts` (extended)

**Interfaces:**
- Consumes: `buildAgenda`, `AgendaFilter`, `AgendaItem` (Task 3); `loadAgenda` (Task 5); `closePastTasksDaily`, `useTaskAction`, `closeTask` from `@/hooks/useTasks`; `listDoneTasks` (existing); `editTask`, `deleteTask`, `addManualTask`, `setTaskStatus` (Task 6); `alertsForTask`, `dropTaskAlerts` (Task 7); `requestReschedule`.
- Produces:
  - `QUERY_READS.agenda = ['tasks', 'mail', 'sharing', 'plan', 'transactions', 'settings']`, `QUERY_READS.agendaPast = ['tasks', 'mail']`, `WRITE_AREAS.agendaEdit = ['tasks', 'alerts', 'outbox']`
  - `interface AgendaRow { key: string; type: 'appointment' | 'todo' | 'payment'; title: string; sub: string; alert: string | null; amount: string | null; chips: string[]; tone: 'normal' | 'past'; tick: boolean; taskId?: number; target?: PaymentTarget; marker?: MarkerView }`
  - `interface AgendaSection { key: string; title: string; rows: AgendaRow[] }`
  - `buildAgendaSections(view: AgendaView, o: { lang: Lang; today: string; markers?: Map<number, Marker>; now: Date }): AgendaSection[]`
  - `useAgenda(filter: AgendaFilter): { sections: AgendaSection[]; empty: boolean; pastCount: number; sharing: boolean } | undefined`
  - `useAgendaPast(enabled: boolean): { data: AgendaRow[] | undefined; fetchNextPage: () => void }`
  - `useAgendaWrites(): { save(input: AgendaSave): Promise<number>; remove(id: number): Promise<void>; setDone(id: number, done: boolean): Promise<void> }` with `AgendaSave = (ManualTaskInput & { id?: undefined }) | ({ id: number } & Partial<ManualTaskInput>)`
  - `paymentRoute(target: PaymentTarget): string` in `src/screens/agendaRoutes.ts`

- [ ] **Step 1: Write the failing rows test**

`src/hooks/__tests__/agendaRows.test.ts`:

```ts
import { buildAgenda, type AgendaPayment, type AgendaTask } from '@/engine/agenda';
import { buildAgendaSections } from '../agendaRows';

const today = '2026-10-05';
const now = new Date('2026-10-05T08:00:00Z');
const T = (o: Partial<AgendaTask>): AgendaTask => ({ id: 1, source: 'manual', kind: 'appointment', title: 'Dentist', startsAt: null, endsAt: null, dueAt: null, dueTime: null, place: null, notes: null, alertMode: null, status: 'open', urgency: 0, sender: '', ...o });
const rent: AgendaPayment = { key: 'pay:fixed_cost:1:2026-10-05', source: 'fixed_cost', label: 'Rent', amountCents: 115000, day: '2026-10-05', target: { type: 'commitment', id: 1 } };
const sections = (tasks: AgendaTask[], payments: AgendaPayment[] = []) => buildAgendaSections(buildAgenda({ today, tasks, payments, filter: 'all' }), { lang: 'en', today, now });

test('section titles: Overdue, Today, Tomorrow, a dated day, No date', () => {
  const s = sections([
    T({ id: 1, kind: 'action', dueAt: '2026-10-01' }), T({ id: 2, startsAt: '2026-10-05T09:00' }), T({ id: 3, startsAt: '2026-10-06T09:00' }),
    T({ id: 4, startsAt: '2026-10-08T09:00' }), T({ id: 5, kind: 'action' }),
  ]);
  expect(s.map((x) => x.title)).toEqual(['Overdue', 'Today', 'Tomorrow', 'Thu 8 Oct', 'No date']);
});

test('a timed typed row: hour, place, source, alert time; a payment row: all day, source, amount', () => {
  const [today_] = sections([T({ startsAt: '2026-10-05T10:30', place: 'Centrum' })], [rent]);
  const [appt, pay] = today_.rows;
  expect(appt.sub).toBe('10:30 · Centrum · Added by hand');
  expect(appt.alert).toBe('Alert 09:30');
  expect(pay).toMatchObject({ title: 'Rent', sub: 'All day · Fixed cost', amount: '€1,150.00', tick: false });
});

test('a mail row names its sender; a to-do has a tick; a past appointment is greyed', () => {
  const s = sections([T({ id: 1, source: 'mail', sender: 'praktijk@tandarts.nl', startsAt: '2026-10-03T09:00', status: 'done' }), T({ id: 2, kind: 'action', dueAt: '2026-10-06' })]);
  const past = s[0].rows[0];
  expect(past.tone).toBe('past');
  expect(past.sub.startsWith('Fri 3 Oct')).toBe(true);
  expect(past.sub).toContain('Email · ');
  expect(s[1].rows[0].tick).toBe(true);
});

test('an alert on another day says the day before', () => {
  const [s] = sections([T({ kind: 'action', dueAt: '2026-10-06', alertMode: '1d' })]);
  expect(s.rows[0].alert).toBe('Alert the day before 09:00');
});
```

(Sections are Overdue? — in the third test `s[0]` is the past appointment's own day section `Fri 3 Oct`; the second to-do sits in `Tomorrow`.)

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest src/hooks/__tests__/agendaRows.test.ts`
Expected: FAIL, `Cannot find module '../agendaRows'`.

- [ ] **Step 3: Implement query keys, routes and rows**

`src/hooks/queryKeys.ts`: in `QUERY_READS` after `tasksOpenCount` add
```ts
  agenda: ['tasks', 'mail', 'sharing', 'plan', 'transactions', 'settings'],
  agendaPast: ['tasks', 'mail'],
```
and in `WRITE_AREAS` after `taskAdd` add
```ts
  // The Agenda's own add, edit, delete and tick: tasks, their alerts, and what a shared one leaves in the outbox.
  agendaEdit: ['tasks', 'alerts', 'outbox'],
```

`src/screens/agendaRoutes.ts`:

```ts
import type { PaymentTarget } from '@/engine/agenda';

// Where a payment row opens (spec §4: "tapping one opens its fixed cost or outstanding item"). One place; C3 and C6 rename routes here.
export function paymentRoute(t: PaymentTarget): string {
  switch (t.type) {
    case 'commitment': return `/plan/fixed/${t.id}`;
    case 'liability': return '/plan/outstanding';
    case 'provision':
    case 'calendar': return '/plan/provisions';
  }
}
```

`src/hooks/agendaRows.ts`:

```ts
import type { AgendaItem, AgendaView, PaymentSource, PaymentTarget } from '@/engine/agenda';
import { displayNameFor } from '@/integrations/mail/senders';
import { t, trStored } from '@/i18n';
import { formatCents } from '@/lib/money';
import { addDays, formatDayWithWeekday } from '@/lib/dates';
import type { Marker } from '@/sharing/markers';
import { markerView, type MarkerView } from '@/sharing/markerView';
import type { Lang } from '@/state/session';

export interface AgendaRow {
  key: string; type: AgendaItem['type']; title: string; sub: string; alert: string | null; amount: string | null; chips: string[];
  tone: 'normal' | 'past'; tick: boolean; taskId?: number; target?: PaymentTarget; marker?: MarkerView;
}
export interface AgendaSection { key: string; title: string; rows: AgendaRow[] }

const SOURCE_LABEL: Record<PaymentSource, string> = { fixed_cost: 'fixed-cost', outstanding: 'outstanding', contract_notice: 'notice-deadline', yearly_cost: 'yearly-cost' };
/** A time inside a sentence must not mirror in Arabic: wrapped in an LTR isolate. */
const ltr = (s: string) => `⁦${s}⁩`;
const join = (parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(' · ');

function sourceOf(i: AgendaItem, lang: Lang): string {
  if (i.sourceKind === 'mail') return `${t('email', lang)} · ${displayNameFor(i.sender ?? '')}`;
  if (i.sourceKind === 'manual') return t('added-by-hand', lang);
  return t(SOURCE_LABEL[i.sourceKind], lang);
}

function alertLabel(i: AgendaItem, lang: Lang): string | null {
  if (!i.alertAt) return null;
  const [day, time] = i.alertAt.split('T');
  return `${t(day === i.day ? 'alert' : 'alert-the-day-before', lang)} ${ltr(time)}`;
}

function rowOf(i: AgendaItem, lang: Lang, marks: Map<number, Marker> | undefined, now: Date, withDay: boolean): AgendaRow {
  const when = i.time ? ltr(i.time) : t('all-day', lang);
  // A past row (the grey window and the Past list) names its own day, because it is not under a day heading of today.
  const dayPart = withDay && i.day ? formatDayWithWeekday(i.day, lang) : null;
  const marker = i.taskId != null ? markerView(marks?.get(i.taskId), now, lang) : null;
  return {
    key: i.key, type: i.type, title: i.type === 'payment' ? trStored(i.title, lang) : trStored(i.title, lang),
    sub: join([dayPart && `${dayPart} ${i.time ? ltr(i.time) : ''}`.trim(), !dayPart && when, i.place && trStored(i.place, lang), sourceOf(i, lang)]),
    alert: alertLabel(i, lang), amount: i.amountCents != null ? formatCents(i.amountCents, { lang }) : null, chips: [],
    tone: i.past ? 'past' : 'normal', tick: i.type === 'todo',
    ...(i.taskId != null ? { taskId: i.taskId } : {}), ...(i.target ? { target: i.target } : {}), ...(marker ? { marker } : {}),
  };
}

const dayTitle = (day: string, today: string, lang: Lang) =>
  day === today ? t('today', lang) : day === addDays(today, 1) ? t('tomorrow', lang) : formatDayWithWeekday(day, lang);

export function buildAgendaSections(view: AgendaView, o: { lang: Lang; today: string; markers?: Map<number, Marker>; now: Date }): AgendaSection[] {
  const rows = (items: AgendaItem[], withDay = false) => items.map((i) => rowOf(i, o.lang, o.markers, o.now, withDay || i.past));
  const out: AgendaSection[] = [];
  if (view.overdue.length) out.push({ key: 'overdue', title: t('overdue', o.lang), rows: rows(view.overdue, true) });
  for (const d of view.days) out.push({ key: d.day, title: dayTitle(d.day, o.today, o.lang), rows: rows(d.items) });
  if (view.noDate.length) out.push({ key: 'nodate', title: t('no-date', o.lang), rows: rows(view.noDate) });
  return out;
}

export { rowOf as agendaRowOf };
```

Check the two helper names exist: `grep -n "export function formatDayWithWeekday" src/lib/dates.ts` and `grep -n "export function markerView\|export const markerView" src/sharing/markerView.ts` — Expected: both found. `formatDayWithWeekday(iso, lang)` yields "Thu 8 Oct" in English; adjust the expectation strings in the Step 1 test to the exact output if the library prints differently (run the test once and read the diff).

- [ ] **Step 4: Run to verify it passes**

Run: `npx jest src/hooks/__tests__/agendaRows.test.ts`
Expected: PASS.

- [ ] **Step 5: Implement the hook, with the writes**

`src/hooks/useAgenda.ts`:

```ts
import { useMemo } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { addManualTask, deleteTask, editTask, getTask, listDoneTasks, setTaskStatus, type DoneCursor, type ManualTaskInput } from '@/data/repos/tasks';
import { buildAgenda, type AgendaFilter, type AgendaTask } from '@/engine/agenda';
import { loadAgenda } from '@/services/agenda/load';
import { alertsForTask, dropTaskAlerts } from '@/services/alerts/tasks';
import { requestReschedule } from '@/services/notifications/Scheduler';
import { shareView } from '@/sharing/markers';
import { useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { useSession } from '@/state/session';
import { closePastTasksDaily } from './useTasks';
import { buildAgendaSections, agendaRowOf, type AgendaRow, type AgendaSection } from './agendaRows';
import { invalidate, qk } from './queryKeys';
import { DEMO_AGENDA } from '@/data/demo/agenda';

export interface AgendaData { sections: AgendaSection[]; empty: boolean; pastCount: number; sharing: boolean }

export function useAgenda(filter: AgendaFilter): AgendaData | undefined {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const lang = useSession((s) => s.lang);
  const digits = useSession((s) => s.digits);
  const now = useClock();
  const today = amsterdamDay(now);
  const q = useQuery({
    queryKey: [qk.agenda, demo, demo ? state : null],
    enabled: !demo,
    queryFn: async () => {
      const db = getDb();
      await closePastTasksDaily(db, new Date());
      const src = await loadAgenda(db, new Date());
      const typed = src.tasks.filter((t) => t.source === 'manual').map((t) => t.id);
      const view = await shareView(db, 'task', typed);
      return { ...src, marks: view.marks, sharing: !!view.others };
    },
  });
  const src = demo ? DEMO_AGENDA(state) : q.data;
  // Rebuilt when the Amsterdam day, the language or the digits change, not on every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => {
    if (!src) return undefined;
    const sections = buildAgendaSections(buildAgenda({ today, tasks: src.tasks, payments: src.payments, filter }), { lang, today, markers: src.marks, now });
    return { sections, empty: state === 'empty' || (sections.length === 0 && filter === 'all'), pastCount: src.pastCount ?? 0, sharing: src.sharing };
  }, [src, today, lang, digits, filter, state]);
}

/** Done items, a page at a time, newest first: the Past list. */
export function useAgendaPast(enabled: boolean): { data: AgendaRow[] | undefined; fetchNextPage: () => void } {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const now = useClock();
  const q = useInfiniteQuery({
    queryKey: [qk.agendaPast, demo],
    enabled: enabled && !demo,
    initialPageParam: null as DoneCursor | null,
    queryFn: async ({ pageParam }) => {
      const page = await listDoneTasks(getDb(), pageParam);
      return { rows: page.rows, next: page.next };
    },
    getNextPageParam: (last: { next: DoneCursor | null }) => last.next ?? undefined,
  });
  const today = amsterdamDay(now);
  const data = useMemo(() => {
    const tasks = demo ? DEMO_AGENDA(null).past : q.data?.pages.flatMap((p) => p.rows);
    if (!tasks) return undefined;
    const view = buildAgenda({ today, tasks: tasks.map((t): AgendaTask => ({ ...(t as AgendaTask), status: 'open' })), payments: [], filter: 'all' });
    // Past shows every done item by its own day: reuse the row builder on the items directly.
    const items = [...view.overdue, ...view.days.flatMap((d) => d.items), ...view.noDate];
    return items.map((i) => ({ ...agendaRowOf(i, lang, undefined, now, true), tone: 'past' as const, tick: false }));
  }, [demo, q.data, today, lang]);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = q;
  return { data, fetchNextPage: () => { if (hasNextPage && !isFetchingNextPage) void fetchNextPage(); } };
}

export type AgendaSave = (ManualTaskInput & { id?: undefined }) | ({ id: number } & Partial<ManualTaskInput>);

/** Every Agenda write: it re-evaluates the item's alerts, asks for one notification reschedule and refreshes what reads tasks. */
export function useAgendaWrites() {
  const client = useQueryClient();
  const done = async (id?: number) => {
    if (id != null) { const task = await getTask(getDb(), id); if (task) await alertsForTask(getDb(), task, new Date()); }
    requestReschedule(getDb);
    await invalidate(client, 'agendaEdit');
  };
  return {
    async save(input: AgendaSave): Promise<number> {
      const db = getDb(), now = new Date();
      if (input.id == null) { const id = await addManualTask(db, input as ManualTaskInput, now); await done(id); return id; }
      const { id, ...patch } = input;
      await editTask(db, id, patch, now);
      await done(id);
      return id;
    },
    async remove(id: number): Promise<void> {
      const db = getDb(), now = new Date();
      await dropTaskAlerts(db, id, now);
      await deleteTask(db, id, now);
      await done();
    },
    async setDone(id: number, isDone: boolean): Promise<void> {
      const db = getDb(), now = new Date();
      await setTaskStatus(db, id, isDone ? 'done' : 'open', now);
      if (isDone) await dropTaskAlerts(db, id, now);
      await done(isDone ? undefined : id);
    },
  };
}
```

Create the demo data `src/data/demo/agenda.ts` (the frame's rows; the visual test renders it with `?demo=1`):

```ts
import type { AgendaPayment, AgendaTask } from '@/engine/agenda';
import { demoClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { addDays } from '@/lib/dateMath';
import type { Marker } from '@/sharing/markers';

// The prototype's Agenda frames (prototype `areas/agenda-screens.html` s-agenda): the demo clock's today is the frame's "Today".
const task = (o: Partial<AgendaTask> & Pick<AgendaTask, 'id' | 'title'>): AgendaTask => ({
  source: 'mail', kind: 'appointment', startsAt: null, endsAt: null, dueAt: null, dueTime: null, place: null, notes: null, alertMode: null, status: 'open', urgency: 0, sender: '', ...o,
});

export interface DemoAgenda { tasks: AgendaTask[]; payments: AgendaPayment[]; past: AgendaTask[]; pastCount: number; marks?: Map<number, Marker>; sharing: boolean }

export function DEMO_AGENDA(state: string | null): DemoAgenda {
  const today = amsterdamDay(demoClock());
  const d = (n: number) => addDays(today, n);
  if (state === 'empty') return { tasks: [], payments: [], past: [], pastCount: 0, sharing: false };
  const tasks = [
    task({ id: 1, kind: 'action', title: 'Formulier school terugsturen', sender: 'info@school.nl', dueAt: d(-2) }),
    task({ id: 2, title: 'Tandarts — controle', sender: 'praktijk@tandarts.nl', startsAt: `${today}T10:30`, place: 'Tandartspraktijk Centrum' }),
    task({ id: 3, source: 'manual', kind: 'action', title: 'Huurverhoging bekijken', dueAt: d(1) }),
    task({ id: 4, kind: 'action', title: 'Paspoort verlengen — afspraak maken', sender: 'noreply@utrecht.nl', urgency: 3 }),
  ];
  const payments: AgendaPayment[] = [
    { key: 'pay:fixed_cost:1', source: 'fixed_cost', label: 'Rent', amountCents: 115000, day: today, target: { type: 'commitment', id: 1 } },
    { key: 'pay:outstanding:1', source: 'outstanding', label: 'Klarna', amountCents: 4750, day: d(1), target: { type: 'liability', id: 1 } },
    { key: 'pay:contract_notice:2', source: 'contract_notice', label: 'Energie', amountCents: null, day: d(3), target: { type: 'commitment', id: 2 } },
  ];
  const past = [task({ id: 5, title: 'Keuring auto', sender: 'garage@garage.nl', startsAt: `${d(-3)}T09:00`, status: 'done' }), task({ id: 6, source: 'manual', kind: 'action', title: 'Tandartsrekening betalen', dueAt: d(-5), status: 'done' })];
  return { tasks, payments, past, pastCount: past.length, sharing: state === 'shared' };
}
```

The urgent chip comes from `AgendaItem.urgent` (Task 3): add `chips: i.urgent ? [t('urgent', lang)] : []` to the object `rowOf` returns in `agendaRows.ts`, replacing `chips: []`.

- [ ] **Step 6: Extend the key registry test and the perf test**

Run: `npx jest src/hooks/__tests__/queryKeys.test.ts`
Expected: PASS (the test walks `QUERY_READS`; both new roots read declared areas). If it fails on a hook key without a root, the `qk.agenda` use in `useAgenda` is the cause: check the spelling.

In `src/hooks/__tests__/hooks.perf.test.ts` register the hook the same way `useTasks` is registered:
- line 83 area: `import { useAgenda } from '@/hooks/useAgenda';`
- line 104 (`const H = { ... useTasks, ...`): add `useAgenda` after `useTasks`.
- line 277: after `{ name: 'useTasks', hook: () => H.useTasks(), langs: ALL },` add `{ name: 'useAgenda', hook: () => H.useAgenda('all'), langs: ALL },`.
- line 299 `langsOf`: add `useAgenda: ALL`.
- line 300 (the name list): add `'useAgenda'` after `'useTasks'`.
- line 369: after `['useTasks', () => H.useTasks()],` add `['useAgenda', () => H.useAgenda('all')],`.

Run: `npx jest --runInBand --testPathIgnorePatterns=/node_modules/ src/hooks/__tests__/hooks.perf.test.ts`
Expected: PASS: `useAgenda` at most 10 ms and 15 statements, and no statement scans transactions, receipts, receipt_items or alerts without an index. If it breaches the statement budget, the culprit is `loadCycleInputs` (3) plus 5 reads (8) plus `currentCycle` (2): within budget.

- [ ] **Step 7: Commit**

```bash
git add src/hooks src/screens/agendaRoutes.ts src/data/demo/agenda.ts src/engine
git commit -m "feat(agenda): query keys, row builder and the useAgenda hooks" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 9: The Agenda screens and routes

**Files:**
- Create: `src/screens/Agenda.tsx`, `src/screens/AgendaPast.tsx`
- Modify: `app/(tabs)/agenda/index.tsx` (C3 left it rendering `Todo`); create `app/(tabs)/agenda/past.tsx` and, only if C3 did not make one, `app/(tabs)/agenda/_layout.tsx`
- Test: `src/screens/__tests__/Agenda.test.tsx`
- Modify: `tools/design-sync/tests/routes.json` (set the new entries to `"status": "done"` once the visual test passes)

**Interfaces:**
- Consumes: `useAgenda`, `useAgendaPast`, `useAgendaWrites` (Task 8); `paymentRoute` (Task 8); `TabSectionList` from `@/components/TabScreen` (C3: it draws the area header from `title`; the + button is the tab layout's); `ListRow`, `ListSlice`, `SectionHeader`, `Chip`, `EmptyState`, `SharedMarker`, `Press` (existing); `goBack` (nav-back).
- Produces: routes `/agenda` (query `filter`, `item`, `state`), `/agenda/past`; the testIDs `screen-agenda`, `screen-agenda-empty`, `screen-agenda-shared`, `screen-agenda-past` and `agenda-tick-<taskId>`.

- [ ] **Step 1: Check what C3 already created**

Run: `ls "app/(tabs)"; grep -n "agenda" -i src/components/TabBar.tsx "app/(tabs)/_layout.tsx" | head`
Expected: a `(tabs)/agenda` folder or a stub, and an `agenda` entry in `TABS`. If the folder is a stub, replace its `index.tsx`; if C3 did not register the tab (it should have), stop and report instead of adding a tab here.

- [ ] **Step 2: Write the failing screen test**

`src/screens/__tests__/Agenda.test.tsx` (copy the render harness (providers, safe area, session reset) from `src/screens/__tests__/Todo.test.tsx`, which this task deletes in Task 11; read it first with `sed -n 1,60p src/screens/__tests__/Todo.test.tsx`):

```tsx
import { fireEvent, screen } from '@testing-library/react-native';
import { Agenda } from '../Agenda';
import { renderScreen } from '@/test-utils/renderScreen'; // the helper Todo.test.tsx builds on; if it is local to that file, copy it here

// Spec §4: a list grouped by day with filters, ticks and payment rows that open their fixed cost.
const push = jest.fn();
jest.mock('expo-router', () => ({ ...jest.requireActual('expo-router'), useRouter: () => ({ push, back: jest.fn() }), useLocalSearchParams: () => ({}) }));

beforeEach(() => push.mockClear());

test('the demo agenda shows the day groups, the filters and a payment amount', async () => {
  renderScreen(<Agenda />, { demo: true });
  expect(await screen.findByText('Overdue')).toBeTruthy();
  expect(screen.getByText('Today')).toBeTruthy();
  expect(screen.getByText('Tomorrow')).toBeTruthy();
  expect(screen.getByText('€1,150.00')).toBeTruthy();
  expect(screen.getByText('Appointments')).toBeTruthy();
});

test('the Payments filter hides the appointments and to-dos', async () => {
  renderScreen(<Agenda />, { demo: true });
  fireEvent.press(await screen.findByText('Payments'));
  expect(screen.queryByText('Tandarts — controle')).toBeNull();
  expect(screen.getByText('Rent')).toBeTruthy();
});

test('tapping a payment opens its fixed cost', async () => {
  renderScreen(<Agenda />, { demo: true });
  fireEvent.press(await screen.findByText('Rent'));
  expect(push).toHaveBeenCalledWith('/plan/fixed/1');
});

test('the empty state is one instruction with one button', async () => {
  renderScreen(<Agenda />, { demo: true, state: 'empty' });
  expect(await screen.findByText('Nothing coming up. Add an appointment or a reminder.')).toBeTruthy();
  expect(screen.getByText('Add an appointment or a reminder')).toBeTruthy();
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx jest src/screens/__tests__/Agenda.test.tsx`
Expected: FAIL, `Cannot find module '../Agenda'`.

- [ ] **Step 4: Implement the screens**

`src/screens/Agenda.tsx` (structure follows `Todo.tsx`; the screen is a `TabSectionList` with `title`, as the Inbox is after C3):

```tsx
import { memo, useCallback, useMemo, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SectionList, View, type SectionListRenderItem } from 'react-native';
import { TabSectionList } from '@/components/TabScreen';
import { SectionHeader } from '@/components/SectionHeader';
import { ListSlice } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { EmptyState } from '@/components/EmptyState';
import { Chip } from '@/components/Chip';
import { SharedMarker } from '@/components/SharedMarker';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { Icon } from '@/components/Icon';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { useAgenda, useAgendaWrites } from '@/hooks/useAgenda';
import type { AgendaRow, AgendaSection } from '@/hooks/agendaRows';
import type { AgendaFilter } from '@/engine/agenda';
import { paymentRoute } from './agendaRoutes';

// prototype Screen/Agenda (areas/agenda-screens.html) (spec 2026-10-05 §4): one list, grouped by day, with filters. A
// to-do ends in a tick; a payment opens its fixed cost or outstanding item; the rest open the item sheet.
const FILTERS: { key: AgendaFilter; label: string }[] = [
  { key: 'all', label: 'all' }, { key: 'appointments', label: 'appointments' }, { key: 'todos', label: 'to-dos' }, { key: 'payments', label: 'payments' },
];
const FIRST_RENDER = 20;
const TILE: Record<AgendaRow['type'], 'calendar' | 'flag' | 'bank'> = { appointment: 'calendar', todo: 'flag', payment: 'bank' };

const Row = memo(function Row({ r, index, count, onOpen, onTick }: { r: AgendaRow; index: number; count: number; onOpen: (r: AgendaRow) => void; onTick: (r: AgendaRow) => void }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const tile = { icon: TILE[r.type], color: r.marker ? (r.marker.hue === 'brand' ? color.brand : categoryColor(r.marker.hue)) : color.brand };
  const sub = r.alert ? `${r.sub}\n${r.alert}` : r.sub;
  const right = r.tick ? (
    <Press testID={`agenda-tick-${r.taskId}`} accessibilityRole="checkbox" accessibilityLabel={t('done', lang)} onPress={() => onTick(r)}>
      <View style={{ width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: color['ink-3'], alignItems: 'center', justifyContent: 'center' }}><Icon name="check" size={16} color={color['ink-3']} /></View>
    </Press>
  ) : undefined;
  return (
    <ListSlice index={index} count={count}>
      <ListRow two chevron={!r.tick} tile={tile} title={r.title} sub={sub} value={r.amount ?? undefined} chips={r.chips.map((label) => ({ label }))} after={r.marker ? <SharedMarker m={r.marker} /> : undefined} right={right} onPress={() => onOpen(r)} />
    </ListSlice>
  );
});

export function Agenda() {
  const router = useRouter();
  const params = useLocalSearchParams<{ filter?: string; item?: string }>();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const writes = useAgendaWrites();
  const initial = (['appointments', 'todos', 'payments'] as const).find((f) => f === params.filter) ?? 'all';
  const [filter, setFilter] = useState<AgendaFilter>(initial);
  const data = useAgenda(filter);

  const open = useCallback((r: AgendaRow) => {
    if (r.target) router.push(paymentRoute(r.target));
    else if (r.taskId != null) openSheet('agenda-detail', { id: r.taskId });
  }, [router, openSheet]);
  const tick = useCallback((r: AgendaRow) => { if (r.taskId != null && !demo) void writes.setDone(r.taskId, true); }, [writes, demo]);
  const renderItem = useCallback<SectionListRenderItem<AgendaRow, AgendaSection>>(({ item, index, section }) => (
    <Row r={item} index={index} count={section.rows.length} onOpen={open} onTick={tick} />
  ), [open, tick]);
  const sections = useMemo(() => (data?.sections ?? []).map((s) => ({ ...s, data: s.rows })), [data]);

  return (
    <TabSectionList<AgendaRow, AgendaSection>
      testID={state === 'empty' ? 'screen-agenda-empty' : demo && state === 'shared' ? 'screen-agenda-shared' : 'screen-agenda'}
      title={t('agenda', lang)}
      header={(
        <>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            {FILTERS.map((f) => <Chip key={f.key} filter pressed={filter === f.key} label={t(f.label, lang)} onPress={() => setFilter(f.key)} />)}
          </View>
          {data?.empty && (
            <EmptyState icon="calendar" text={t('nothing-coming-up-add-an-appointment-or-a-reminder', lang)} screen
              action={{ label: t('add-an-appointment-or-a-reminder', lang), onPress: () => openSheet('agenda-item', { kind: 'appointment' }) }} />
          )}
        </>
      )}
      sections={sections}
      keyExtractor={(r) => r.key}
      renderItem={renderItem}
      renderSectionHeader={({ section }) => <SectionHeader title={section.title} marginTop={section.key === sections[0]?.key ? 20 : undefined} />}
      initialNumToRender={FIRST_RENDER}
      maxToRenderPerBatch={FIRST_RENDER}
      windowSize={11}
      ListFooterComponent={(
        <>
          {data?.pastCount ? <SectionHeader title={t('past', lang)} link={{ label: t('show-past-items', lang), onPress: () => router.push('/agenda/past') }} /> : null}
          {data?.sharing ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('only-to-dos-you-typed-are-shared-to-dos-from-your-mail-stay-on-this-phone', lang)}</Txt> : null}
        </>
      )}
    />
  );
}
```

(The screen is a `TabSectionList` like the Inbox after C3: the area header comes from its `title`, the + button from C3's `PlusFab` in the tab layout. If `Chip` has no `filter`/`pressed` props, use the Transactions screen's filter chip: `grep -n "filter" src/components/Chip.tsx src/screens/Transactions.tsx | head`. The `testID="agenda-list"` of the earlier draft is not set: the `TabSectionList` sets its own `tab-scroll`; the tests find rows by text. Remove the `useTheme` destructuring of `space` if it is now unused.)

`src/screens/AgendaPast.tsx`: a back-header screen (`ScreenHeader` with `goBack`, like the other pushed screens after nav-back) listing `useAgendaPast(true).data` in a `FlatList` of `ListSlice`/`ListRow` (`two`, `chevron`, tile `calendar` or `flag`, title, sub), `onEndReached={fetchNextPage}`, `testID` `screen-agenda-past`; a row press opens `openSheet('agenda-detail', { id: taskId })`.

Routes:
- `app/(tabs)/agenda/_layout.tsx`: only if absent: copy the nested Stack layout C3 made for `shopping` and name its screens `index` and `past`.
- `app/(tabs)/agenda/index.tsx`: `import { Agenda } from '@/screens/Agenda'; export default function Screen() { return <Agenda />; }` (replacing C3's `Todo` render).
- `app/(tabs)/agenda/past.tsx`: same with `AgendaPast`.

- [ ] **Step 5: Run to verify it passes**

Run: `npx jest src/screens/__tests__/Agenda.test.tsx`
Expected: PASS. Add the string ids the screen uses and the strings file does not have yet (`done`, `tomorrow`, `no-date`, `urgent`, `all`) to the prototype per Task 1 step 1 if the test reports a missing id (`t()` throws on a missing key in tests).

- [ ] **Step 6: Visual check and routes.json**

Run: `npm run visual:static` in one terminal; in another: `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts -g "agenda"`
Expected: PASS for `agenda`, `agenda-empty`, `agenda-shared`, `agenda-past` in en, nl and ar. A difference above the threshold is a screen bug: fix the screen, never the reference. Then set the four screen entries and the three sheet entries in `routes.json` to `"status": "done"` once Task 10 has built the sheets.

- [ ] **Step 7: Commit**

```bash
git add src/screens "app/(tabs)/agenda" tools/design-sync/tests/routes.json
git commit -m "feat(agenda): the Agenda and Past screens" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 10: The two sheets, and re-pointing the + sheet

**Files:**
- Create: `src/components/sheets/AgendaItem.tsx`, `src/components/sheets/AgendaDetail.tsx`
- Modify: `src/components/sheets/index.ts` (register `agenda-item`, `agenda-detail`), `src/state/overlay.ts:3` and `:42` (add both ids to `SheetId` and `SHEET_IDS`)
- Modify: C3's + sheet (find with `grep -rn "task-add\|'task'" src/components src/screens`): open `agenda-item` with `{ kind: 'appointment' }` and `{ kind: 'reminder' }`
- Modify: `src/components/sheets/ShareItem.tsx` (its `edit` hand-off to the to-do's sheet)
- Test: `src/components/sheets/__tests__/AgendaSheets.test.tsx`

**Interfaces:**
- Consumes: `useAgendaWrites` (Task 8), `alertAtFor` (Task 3), `getTask` (via a small `useAgendaItem(id)` query added here), `Dialog`, `TextField`, `Chip`, `Button`, `useSheetSticky`.
- Produces: sheet `agenda-item` with props `{ kind?: 'appointment' | 'reminder'; id?: number }` (an `id` edits); sheet `agenda-detail` with props `{ id: number }`; hook `useAgendaItem(id: number | undefined): AgendaTask | undefined` in `src/hooks/useAgenda.ts`; the form-to-row mapping `toTaskFields(f: AgendaForm): ManualTaskInput` and `fromTask(t: AgendaTask): AgendaForm` exported from `AgendaItem.tsx`; `interface AgendaForm { kind: 'appointment' | 'reminder'; title: string; date: string; time: string; place: string; alert: AlertMode | null; notes: string }`.

- [ ] **Step 1: Write the failing tests**

`src/components/sheets/__tests__/AgendaSheets.test.tsx` (harness copied from `Task.test.tsx`: `renderSheet`, `mockDb`, mock `@/data/db`, `@/services/notifications/Scheduler`):

```tsx
import { toTaskFields, fromTask, type AgendaForm } from '../AgendaItem';
import type { AgendaTask } from '@/engine/agenda';

const form = (o: Partial<AgendaForm> = {}): AgendaForm => ({ kind: 'appointment', title: ' Dentist ', date: '2026-10-08', time: '10:30', place: '', alert: null, notes: '', ...o });

test('an appointment with a time becomes startsAt; without a time it is known by its day', () => {
  expect(toTaskFields(form())).toEqual({ kind: 'appointment', title: 'Dentist', startsAt: '2026-10-08T10:30', endsAt: null, dueAt: null, dueTime: null, place: null, notes: null, alertMode: null });
  expect(toTaskFields(form({ time: '' }))).toMatchObject({ startsAt: null, dueAt: '2026-10-08', dueTime: null });
});

test('a reminder is an action with a day and an optional time', () => {
  expect(toTaskFields(form({ kind: 'reminder', time: '17:00', place: 'Bank', notes: 'card' }))).toEqual({ kind: 'action', title: 'Dentist', startsAt: null, endsAt: null, dueAt: '2026-10-08', dueTime: '17:00', place: 'Bank', notes: 'card', alertMode: null });
});

test('an invalid time is ignored rather than stored', () => {
  expect(toTaskFields(form({ time: '25:99' }))).toMatchObject({ startsAt: null, dueAt: '2026-10-08' });
});

test('fromTask is the inverse for the editable fields', () => {
  const t = { id: 3, source: 'manual', kind: 'action', title: 'Call', startsAt: null, endsAt: null, dueAt: '2026-10-08', dueTime: '17:00', place: null, notes: 'n', alertMode: '15m', status: 'open', urgency: 0, sender: '' } as AgendaTask;
  expect(fromTask(t)).toEqual({ kind: 'reminder', title: 'Call', date: '2026-10-08', time: '17:00', place: '', alert: '15m', notes: 'n' });
});
```

Add component tests in the same file that render `AgendaItem` and press Save with an empty title (shows the `enter-a-name` error, writes nothing), render with `id` and a mail task (shows the line `Your changes win over later emails.`), and render `AgendaDetail` for a done to-do (shows `Mark as not done`) using the mocked `@/hooks/useAgenda` (`useAgendaItem`, `useAgendaWrites`) the way `Task.test.tsx` mocks the repos.

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest src/components/sheets/__tests__/AgendaSheets.test.tsx`
Expected: FAIL, `Cannot find module '../AgendaItem'`.

- [ ] **Step 3: Implement**

`src/hooks/useAgenda.ts`: add

```ts
/** One task for the sheets, read fresh (the list rows are translated views, not the row). */
export function useAgendaItem(id: number | undefined): AgendaTask | undefined {
  const demo = useSession((s) => s.demo);
  const q = useQuery({ queryKey: [qk.agenda, 'item', id], enabled: id != null && !demo, queryFn: async () => { const r = await getTask(getDb(), id!); return r ? ({ ...r } as unknown as AgendaTask) : null; } });
  if (demo) return DEMO_AGENDA(null).tasks.find((t) => t.id === (id ?? 2));
  return q.data ?? undefined;
}
```

`src/components/sheets/AgendaItem.tsx`:

```tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField } from '../primitives/Field';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useAgendaItem, useAgendaWrites } from '@/hooks/useAgenda';
import type { AlertMode, AgendaTask } from '@/engine/agenda';
import type { ManualTaskInput } from '@/data/repos/tasks';
import { amsterdamDay } from '@/lib/dates';
import { log, safeErr } from '@/lib/log';
import { t } from '@/i18n';

// prototype/parts/5b-extra-sheets.html Sheet/AgendaItem and Sheet/AgendaItem-Edit (spec 2026-10-05 §4): title, date, time
// (optional), place (optional), alert, notes. Typed items and mail items edit the same way; a mail item says its edit wins.
export interface AgendaForm { kind: 'appointment' | 'reminder'; title: string; date: string; time: string; place: string; alert: AlertMode | null; notes: string }

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function toTaskFields(f: AgendaForm): ManualTaskInput {
  const time = TIME.test(f.time) ? f.time : null;
  const base = { title: f.title.trim(), place: f.place.trim() || null, notes: f.notes.trim() || null, alertMode: f.alert, endsAt: null };
  if (f.kind === 'appointment') return { kind: 'appointment', ...base, startsAt: time ? `${f.date}T${time}` : null, dueAt: time ? null : f.date, dueTime: null };
  return { kind: 'action', ...base, startsAt: null, dueAt: f.date, dueTime: time };
}

export function fromTask(task: AgendaTask): AgendaForm {
  const date = task.startsAt?.slice(0, 10) ?? task.dueAt ?? '';
  return { kind: task.kind === 'appointment' ? 'appointment' : 'reminder', title: task.title, date, time: task.startsAt?.slice(11, 16) ?? task.dueTime ?? '', place: task.place ?? '', alert: task.alertMode, notes: task.notes ?? '' };
}

// Valid choices: 15 min and 1 hour need a time. An all-day item offers none, on the day, and 1 day before.
const CHOICES: { mode: AlertMode; label: string; timed: boolean }[] = [
  { mode: 'none', label: 'no-alert', timed: false }, { mode: 'at', label: 'at-time', timed: true }, { mode: '15m', label: '15-min-before', timed: true },
  { mode: '1h', label: '1-hour-before', timed: true }, { mode: '1d', label: '1-day-before', timed: false },
];

export function AgendaItem({ kind = 'appointment', id }: { kind?: 'appointment' | 'reminder'; id?: number }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const writes = useAgendaWrites();
  const existing = useAgendaItem(id);
  const [form, setForm] = useState<AgendaForm>(() => (existing ? fromTask(existing) : { kind, title: '', date: amsterdamDay(new Date()), time: '', place: '', alert: null, notes: '' }));
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof AgendaForm>(k: K, v: AgendaForm[K]) => { setForm((f) => ({ ...f, [k]: v })); setError(null); };
  const timed = TIME.test(form.time);
  const editing = id != null;
  const isMail = existing?.source === 'mail';

  function save() {
    if (!form.title.trim()) return setError(t('enter-a-name', lang));
    if (!DAY.test(form.date)) return setError(t('pick-a-date', lang));
    if (demo) return closeSheet();
    const fields = toTaskFields(form);
    writes.save(editing ? { id: id!, ...fields } : fields).then(closeSheet, (e) => { log.error('agenda save failed', safeErr(e)); showToast(t('couldn-t-save-try-again', lang)); });
  }
  useSheetSticky(<Button label={t('save', lang)} variant="primary" onPress={save} />);

  const title = editing ? (form.kind === 'appointment' ? 'edit-appointment' : 'edit-reminder') : form.kind === 'appointment' ? 'new-appointment' : 'new-reminder';
  const choices = CHOICES.filter((c) => timed || !c.timed || c.mode === 'at');
  const label = (c: (typeof CHOICES)[number]) => (c.mode === 'at' && !timed ? 'on-the-day-9-00' : c.label);
  return (
    <>
      <Txt style="title">{t(title, lang)}</Txt>
      <TextField label={t('title', lang)} value={form.title} onChangeText={(v) => set('title', v)} autoFocus={!editing} />
      <TextField label={t('date', lang)} value={form.date} onChangeText={(v) => set('date', v)} keyboardType="numbers-and-punctuation" placeholder="2026-10-08" />
      <TextField label={t('time-optional', lang)} value={form.time} onChangeText={(v) => set('time', v)} keyboardType="numbers-and-punctuation" placeholder="10:30" />
      <TextField label={t('place-optional', lang)} value={form.place} onChangeText={(v) => set('place', v)} />
      <Txt style="label" textStyle={{ marginTop: 16 }}>{t('alert', lang)}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
        {choices.map((c) => <Chip key={c.mode} filter label={t(label(c), lang)} pressed={(form.alert ?? (timed ? '1h' : 'at')) === c.mode} onPress={() => set('alert', c.mode)} />)}
      </View>
      <TextField label={t('notes', lang)} value={form.notes} onChangeText={(v) => set('notes', v)} multiline />
      {isMail ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('your-changes-win-over-later-emails', lang)}</Txt> : null}
      {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
    </>
  );
}
```

(The date field is typed text in `YYYY-MM-DD` and the time field `HH:mm`: React Native has no native date input and the project has no date-picker dependency, and AGENTS.md forbids adding one for this. The prototype frame's native `type="date"` inputs render the same label and value. Add the string `Pick a date` / `Kies een datum` / `اختر تاريخًا` to the prototype per Task 1 step 5 if `pick-a-date` is missing: `grep -c "'Pick a date'" prototype/parts/10-extra-i18n.html`.)

`src/components/sheets/AgendaDetail.tsx`: reads `useAgendaItem(id)`; shows the title (`trStored`), the notes line as `Txt meta`, a `List` of `KvRow`s (Date, Place, Alert time via `alertAtFor`, From for a mail item), and the sticky actions: `Done` (or `Mark as not done` for a done item) calling `writes.setDone`, `Edit` calling `openSheet('agenda-item', { id })`, `Open e-mail` for a mail item with a link (reuse `taskMailLinks` + `mailUrl` exactly as `Task.tsx` does: copy its `Linking.openURL` block), and `Delete` which opens `Dialog` (title `Delete this item?`, body `It will not come back from your mail.` for a mail item, `Cancel` default focus) and on confirm calls `writes.remove(id)` then `closeSheet()`.

Registry: in `src/components/sheets/index.ts` add `'agenda-item': () => require('./AgendaItem').AgendaItem,` and `'agenda-detail': () => require('./AgendaDetail').AgendaDetail,`. In `src/state/overlay.ts` append `| 'agenda-item' | 'agenda-detail'` to the `SheetId` union and `'agenda-item', 'agenda-detail'` to `SHEET_IDS`.

Re-point the + sheet and the share hand-off:
- Run `grep -rn "task-add\|openSheet('task'" src --include=*.tsx | grep -v __tests__` and change each C3 + sheet entry for "Appointment" to `openSheet('agenda-item', { kind: 'appointment' })` and "Reminder or to-do" to `openSheet('agenda-item', { kind: 'reminder' })`.
- `src/components/sheets/ShareItem.tsx`: wherever it opens `edit.sheet === 'task'`, map it to `agenda-item` with `{ id: localId }`.

- [ ] **Step 4: Run to verify it passes**

Run: `npx jest src/components/sheets/__tests__/AgendaSheets.test.tsx src/components/sheets/__tests__/registry.test.ts`
Expected: PASS (the registry test checks every `SheetId` has a registry entry and a prototype frame id).

- [ ] **Step 5: Visual check**

Run: `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts -g "sh-agenda"`
Expected: PASS for `sh-agenda-detail`, `sh-agenda-item`, `sh-agenda-item-edit`. Set their `routes.json` entries (and the four screens from Task 9) to `done`.

- [ ] **Step 6: Commit**

```bash
git add src tools/design-sync/tests/routes.json
git commit -m "feat(agenda): add/edit and detail sheets; the + sheet opens them" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Remove the old Todo screen, sheets and hook parts

**Files:**
- Delete: `src/screens/Todo.tsx`, `src/screens/__tests__/Todo.test.tsx`, `src/components/sheets/Task.tsx`, `src/components/sheets/TaskAdd.tsx`, `src/components/sheets/__tests__/Task.test.tsx`
- Modify: `src/hooks/useTasks.ts` (remove `useTasks`, `useDoneTasks`, `taskLists`, `taskGroup`, `TaskLists`, `useAddTask`; keep `closePastTasksDaily`, `useOpenTaskCount`, `closeTask`, `answerTaskCheck`, `useTaskAction`, `taskView`)
- Modify: `src/components/sheets/index.ts`, `src/state/overlay.ts` (remove `task`, `task-add`)
- Modify: `src/hooks/__tests__/hooks.perf.test.ts` (remove `useTasks`, keep `useAgenda`), `src/screens/__tests__/SharedMarkers.test.tsx`, `tools/design-sync/tests/back-nav.spec.ts` (extend)
- Test: `src/__tests__/agendaRoot.test.tsx`

**Interfaces:**
- Consumes: C3's generated redirect (`/todo` to `/agenda?filter=todos`, its completeness test in `src/navigation/__tests__/`), the Agenda screen (Task 9).
- Produces: the Agenda tab root is `Agenda`; nothing in the app imports the Todo screen or the `task` and `task-add` sheets; stored alert routes `/todo` (rows raised before this plan) keep working through C3's table.

- [ ] **Step 1: Write the failing test**

`src/__tests__/agendaRoot.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react-native';
import Root from '../../app/(tabs)/agenda/index';
import { resolveLegacy } from '@/navigation/legacy';

jest.mock('@/screens/Agenda', () => ({ Agenda: () => { const { Text } = require('react-native'); return <Text>agenda-screen</Text>; } }));

test('the Agenda tab root is the Agenda screen', () => {
  render(<Root />);
  expect(screen.getByText('agenda-screen')).toBeTruthy();
});

test('the old to-do links still land on the Agenda\'s To-dos', () => {
  expect(resolveLegacy('/todo')).toBe('/agenda?filter=todos');
});
```

(`resolveLegacy` and its module name are C3's: `grep -n "export function resolveLegacy" -r src/navigation` and import it from where it is.)

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest src/__tests__/agendaRoot.test.tsx`
Expected: FAIL (the root still renders `Todo`, which the mock does not replace).

- [ ] **Step 3: Implement**

`app/(tabs)/agenda/index.tsx` already renders `Agenda` since Task 9; if the test still fails, the file still imports `Todo`: change it. Delete the files listed. Run `grep -rn "screens/Todo\|sheets/Task'\|sheets/TaskAdd\|useAddTask\|useDoneTasks\|useTasks()" src app tools --include=*.ts --include=*.tsx --include=*.mjs` and remove every remaining reference (the perf test lines added in Task 8 step 6 for `useTasks` go; `SharedMarkers.test.tsx` loses its Todo case and gains the Agenda row marker case using `Agenda` with the shared demo state).

Remove `'task'` and `'task-add'` from `SheetId`, `SHEET_IDS` and `SHEETS`. Remove the `taskAdd` kind from `WRITE_AREAS` only if nothing else uses it (`grep -rn "'taskAdd'" src`).

Extend `tools/design-sync/tests/back-nav.spec.ts` with the new routes, following that file's existing cases (`sed -n 1,60p tools/design-sync/tests/back-nav.spec.ts` to copy the case shape): `/agenda` then Past then Back returns to `/agenda`; a payment row then Back returns to `/agenda`; `/todo` lands on `/agenda` with the To-dos chip pressed.

- [ ] **Step 4: Run to verify it passes**

Run: `npx tsc --noEmit && npx jest src/screens src/components/sheets src/hooks src/__tests__ src/navigation`
Expected: PASS and no type errors (a dangling import of a deleted file shows here).

- [ ] **Step 5: Commit**

```bash
git add -A app src tools
git commit -m "feat(agenda): the Agenda is the tab root; the old Todo screen and sheets are removed" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Gates

**Files:** none new.

- [ ] **Step 1: Types, drift, routes**

Run: `npx tsc --noEmit && node tools/design-sync/check-drift.mjs && node tools/design-sync/gen-strings.mjs --check`
Expected: no type errors; drift 0 problems; strings check clean. Every `agenda*` and `sh-agenda-*` entry in `routes.json` is `done` (the routes check in `tools/design-sync/tests/routes-smoke.spec.ts` fails on a `planned` entry).

- [ ] **Step 2: Unit and perf tests**

Run: `npx jest --clearCache && npm test -- --ci`
Expected: PASS, including the serial perf suites. `useAgenda` is within its budget.

- [ ] **Step 3: Visual suite on a static export**

Run: `npm run visual:static` and, in another terminal, `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts`
Expected: PASS for every screen and sheet in en, nl and ar, and the back-nav spec.

- [ ] **Step 4: Emulator pass on the AVD kompas-p8**

Run the app on the AVD `kompas-p8` and check by hand: (1) the Agenda tab lists today's items and the filters work; (2) the + button, "Appointment", fill title, date, time `10:30`, alert "15 min before", save: the row shows `Alert 10:15`; (3) wait for or advance the time to the alert: one notification arrives, tapping it opens the Agenda on the item; (4) edit the date: the old notification is gone and a new one is scheduled (`adb shell dumpsys alarm | grep kompas` shows one); (5) delete a mail item and run a mail sync: it does not come back; (6) open `/todo` through a stored link (`adb shell am start -a android.intent.action.VIEW -d "kompas:///todo"`): it lands on the Agenda with To-dos pressed; (7) switch to Arabic: the tick moves to the start edge, times and amounts stay left-to-right; (8) a fixed cost paid this period does not show again.

- [ ] **Step 5: Hand-off note**

Record in the PR description: the route names chosen (Rulings), the migration number, the assumption about C1's `commitments.end_date` / `notice_days`, and that C6 must reuse `commitmentPayments`, `liabilityPayments` and `yearlyPayments` from `src/engine/agendaPayments.ts` for its Due list.

---

## Self-review

**Spec coverage (section 4):** one list grouped by day, no calendar, hour or all day, title, place, source, alert time: Tasks 3, 8, 9. Sources (tasks mail and manual, fixed costs due, outstanding instalments, contract notice dates, yearly costs), payments show amount and open their item: Tasks 4, 5, 9. Add, edit, delete for appointments and reminders with title, date, time, place, alert (none, at time, 15 min, 1 h, 1 day; defaults 1 h and 09:00), notes: Tasks 2, 6, 10. Mail items editable (edit wins) and deletable (remembered by `source_ref`): Task 6. Done and the 7-day grey window and Past: Tasks 3, 8, 9. Filters All, Appointments, To-dos, Payments: Tasks 3, 9. Local notifications at the alert time through the alert pipeline and quiet hours, reschedule and cancel on change: Task 7 (quiet hours come from `planNotifications`, unchanged; `useAgendaWrites` calls `requestReschedule`). Todo route redirects: Task 11. The + sheet entries: Task 10. Prototype first, NL and AR: Task 1.

**Placeholder scan:** no TBD. One step defers a prop name to the existing code (the `Chip` filter props), with the grep that finds it; Task 10's `AgendaDetail.tsx` is described rather than shown in full: it reuses `Task.tsx`'s mail-link block verbatim (deleted in Task 11, so the implementer copies it first); the pure logic it depends on is fully tested.

**Type consistency:** `AgendaTask`, `AgendaItem`, `AgendaPayment`, `AlertMode`, `PaymentTarget` are defined once in `src/engine/agenda.ts` and used unchanged by Tasks 4-10. `ManualTaskInput` (Task 6) is the shape `toTaskFields` returns (Task 10). `urgent` is added to `AgendaItem` in Task 8 step 5 and the engine test is extended there.

**Review Focus coverage:** all-day versus timed alerts, Task 3 tests. Later mail overwriting an edit, Task 6 `syncOwnerEdit` test. Deleted mail item returning, Task 6 repo test (`insertTask` returns null). Day boundaries and DST, Task 3 (`23:30` on 25 Oct, 00:30 minus 1 h) and Task 8 (Amsterdam day via `amsterdamDay`). Paid or ended fixed cost, Task 4 engine tests.
