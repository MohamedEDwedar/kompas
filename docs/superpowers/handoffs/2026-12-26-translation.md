# Handoff: incoming text in the app language (branch `incoming-text`), 26 December 2026

Work stopped on the owner's request, in a clean state. This file says where the branch stands, what is left and in which order. Everything a next builder needs is written out here: the plan folder with the ledger and the reviews (`.superpowers/sdd/2026-10-10-incoming-text-translation/`) is on one computer only, not in git.

**In one line:** the feature is built with Google first, and may not go to main like that. On 26 December the owner chose their own AI model instead (step 10b below). That is not built.

| | |
|---|---|
| Branch, worktree | `incoming-text`, `.claude/worktrees/text` |
| Main in it | e023d23c (#75) |
| Head | the commit that last changed this file; runs at the end |
| Spec, plan | `docs/superpowers/specs/2026-10-10-incoming-text-translation-design.md`, `docs/superpowers/plans/2026-10-10-incoming-text-translation.md`. Where they differ from this file, this file wins |
| Pages | `kompas-ui-spec.md` §5.56 (as built: Google first) |

## 1. Three things to know before anything else

1. **Do not merge this branch before step 10b, the privacy review of it, and the clean-up of Task 12 are in.** Today the switch counts as "on" when nothing is set, and the consent is a saved Google key. The review of 229d2ce4 found nothing Critical, but three Important points; they are part of 10b and Task 12.
2. **The update that sends codes instead of names to the Assistant (`known-problems-3`) goes into main first.** The provider that translates also answers in the Assistant. Without the codes it gets the names of people there.
3. **Migration 0047 must be generated again** on the merged tree, after C7 (0046) is in main. A phone skips a migration whose `when` is earlier than the last one it ran. Never edit the files by hand: delete the `.sql`, its snapshot and its journal line, and generate.

## 2. What is built

| Part | Where |
|---|---|
| Table `text_translations`, `transactions.text_source`, migration 0047 | `src/data/schema.ts`, `src/data/repos/textTranslations.ts` |
| Masking: names, amounts, days, numbers and addresses become placeholders, or the text is not sent | `src/integrations/translate/mask.ts`, `bank.ts`, `line.ts`, `words.ts`, `products.ts`, `places.ts` |
| **The one way out**: every request to Google, TypeSafe or the AI model | `gate.ts`; `__tests__/boundary.test.ts` lets nobody past it |
| The flow: what is stored first, then Google, the free rules, TypeSafe, the AI model | `flow.ts` |
| The step after a sync (35 days back), and the request of a page that shows an untranslated text | `src/services/translate/step.ts`, `lazy.ts` |
| Reading: the translation with what was received beside it | `src/services/translate/read.ts`, `context.ts`, `bankText.ts`, `lineText.ts`, `agendaText.ts` |
| Transaction and receipt pages (9a), Settings → Assistant → Translation, the list "Never sent for translation", Language, About (step 10) | `src/screens`, `src/components/sheets/TranslationNames.tsx`, `src/hooks/useTranslationSettings.ts` |
| **The Agenda (9b)**: a mail's title and line in the app language, the received text under them on the sheet, the translated title in the lists | `src/hooks/useAgenda.ts`, `agendaRows.ts`, `src/components/sheets/AgendaDetail.tsx` |
| No picture of Kompas in the list of recent apps (Android 13 and later), for the whole app | `plugins/withNoRecentsPicture.js` |

What the next builder will want to know about 9b:
- A mail's title is drawn as it is given; only typed titles go through the word list (`trStored`), which would rewrite Dutch words inside a finished translation.
- The edit sheet starts from the received title, never from the translated one.
- The test "two renders with no data change" failed now and then because the markers count in minutes: a render across a minute border gives a new object. The test now has a clock that stands still.
- `read.ts` keeps what masking gave (memory only, for the same list of names): 200 agenda titles were masked again at every read.
- The button "Edit translation" on the sheet belongs to Task 11.

"Every screen done" is red for four frames only: `sh-agenda-detail` (its button "Edit translation" is Task 11), `tx-detail-commit`, `sh-item-edit` and `sh-translation-edit` (Task 11).

## 3. What is left, in this order

1. Main moves first: `known-problems-3`, then C7 (0046).
2. Merge main, generate 0047 again (point 3 above).
3. **Step 10b** (section 4), then the privacy reviewer reads that step by itself.
4. **9c**, **Task 11**, **Task 12** (section 5).
5. Visual run, emulator updating from main, a last privacy review, the owner hears section 6, merge.

## 4. Step 10b: the owner's own AI model translates; Google is an extra that is off

**Owner's choice, 26 December 2026.** The rulings behind it are S-51 to S-72. Each is written out below, with the file where it bites today.

### 4.1 Who translates
- **S-51.** A setting `translate.engine`: `model` (the default, also when it is missing) or `google`.
  - With `model` every kind of text goes the way agenda texts go today (`askModel` in `flow.ts`, config `modelOnlyKinds`): the AI model alone. Google and TypeSafe get nothing of a translation. No second flow.
  - With `google` the flow is as built.
  - Rows stored under either stay valid; changing the engine translates nothing again.
- **S-67.** `repolishFlagged` does not run with `model`. With `google` chosen and its key refused, nothing goes, and there is no silent change to the model.

### 4.2 Nothing starts by itself (the most important part)
- **S-52.** The owner already has a working AI key, so a key is no consent any more. The switch "Translate bank and receipt texts" is off after an update and in a new install. Only the owner turns it on, on the page that says what is read. Not an update, a restore, a new key, a new model, a page that opens or a sync. Agenda texts follow the same switch. Product names go to the model as they do in main today, switch or not.
- **S-59.** Only an explicit "on" is on; no setting is off. Today a missing setting is on: `mode.ts:7`, `context.ts:15`. A restore always writes back this phone's own value, and none means off; today it keeps only "off" (`BackupService.ts:190-194`).
- **S-60.** The yes holds for one provider at one address, as `getTaskConfig(db, 'translate')` gives them. When either changes, by hand or by a restore, nothing goes until the owner says yes again on the page, which names the new one. Without a model the switch goes off, and a model that comes later finds it off. Mind the `custom` provider: `model/index.ts` needs no key for it.
- **S-53.** Names first: turning the switch on without names shows the warning. A list that cannot be read stops everything.

### 4.3 What may be sent
- **S-54.** The same for both engines; all rules of the masking stand (a payment to a person is not sent, unless the owner made it a fixed cost and every word is in a list; a line that shows a person or an address is not sent; household names and the list are always held back). Test each rule on the request to the model, not only on the one to Google.
- **S-64.** The texts of one request stand sorted by their own letters, never by day: the Assistant gets names, days and amounts newest first, and place by place the two could be matched. The `id` of a text is its place in the sorted request; today it is the place in the caller's list and would tell the order. Do it in `gate.ts`, for all three receivers.
- **S-71.** A product name with a name of the list "Never sent" (or of the household) in it is not sent and stays as printed, switch on or off: `src/integrations/receipts/productNames.ts`. When the list cannot be read, send no product name either.

### 4.4 The model as the only way
- **S-62.** The constant (`Huur september`) is the test, and it goes before the first text, by itself. HTTP 401, 402, 403 and 404 mean "refused": nothing goes until a test works. One slow answer stops an hour, not a day (`SILENT_KEY` in `gate.ts`), and the page says so.
- **S-57, S-63.** The characters sent to the model are counted per month, apart from Google's, with a stop in the config (450,000). Every request counts: also the second one that the model layer makes by itself after an answer that is no JSON (`model/core.ts:81-104`), and the halves. The limit is looked at before each. So count in the `fetch` that `gate.ts` hands to the model layer, before the request goes; what cannot be counted is not sent.
- **S-63.** No redirect is followed by the model's client, for any task: `redirect: 'error'` in both requests of `model/providers/openaiCompatible.ts`. Expo's own fetch, which the app uses, supports it on Android. The recorded wire requests do not change.

### 4.5 The pages
- **S-55.** Settings → Assistant → Translation, top to bottom: the switch; "What your AI model can read"; the names; the characters sent this month; then one row "Google Translate" (off or on) that opens a page of its own: what Google can read, the six steps, the key, its test, its count, and "Let Google translate first". Without a model: "Set up an AI model first", with the way to it, and the switch cannot be on. The page names the provider, and says that what it does with the texts is in its own terms (some free plans may learn from them).
- **S-56.** "What is sent" and About say only what is true for the choice made: Google's row, its badge and its disclaimer, and TypeSafe's part, appear only with Google on.
- **S-61.** Removing Google's key leaves the names; today "Remove key and names" empties them (`useTranslationSettings.ts:39-42`). The names go only by their own action (the sheet, saved empty), and then the switch goes off.
- **S-66.** Two fixed texts; they are in the table below. "Nothing is sent" is untrue with the switch off, because product names are.
- **S-68.** Google's page says who gets what as `flow.ts` does it: TypeSafe checks the translations that look right, the model gets the doubted ones. The page of today says it the other way round.
- **S-69.** "Paste" stores and sends whatever is on the clipboard today (`keys.ts:35`). A text is taken only with 30 or more letters, digits, `-`, `_` and `.`; else "This does not look like a Google key", nothing stored, nothing sent, and a key that was there stays. Google's documentation (docs.cloud.google.com/docs/authentication/api-keys, read 26 Dec) shows one example of 39 such characters and names no length and no set of characters, so this rule is ours and wider than the example. The same fault is in the older fields for the AI key and TypeSafe; not ruled on.
- **S-70.** Agenda texts leave the step until the Agenda shows them. Settled by 9b: it shows them now.
- **S-72, the Minors.**
  - M-1: say "Amounts, long numbers, addresses …" instead of "Numbers, addresses …": a number up to three digits and a size stay on a receipt line.
  - M-2: S-66. M-3: S-71.
  - M-4: say that payments to people stay as received; otherwise a Dutch app with the switch on seems to do nothing.
  - M-5: the step writes `text_source` by id only (`step.ts:34`); compare `description_raw` as `lazy.ts` does, or an import in between leaves the old text's translation for good.
  - M-6: "Check its name under Answers" also shows for 401 and 402, where the key or the money is the matter.
  - M-7: the clipboard is left alone; the page says nothing about it.
  - M-8: the empty card in the recent apps is not in `docs/DECISIONS.md`.
  - M-9: About speaks of "the AI services you switch on": `known-problems-3` changes that sentence already.
- **S-50, S-65.** Do not reword main's last paragraph under "What is sent": `known-problems-3` changes it. Whoever merges second brings both together.

### 4.6 The prompt
Today it polishes; it has to translate: short Dutch receipt words ("HALFV MELK 1L", "KIPFIL"), bank texts and sentences, into English, Arabic and, for foreign texts, Dutch. Placeholders come back unchanged, a brand stays, nothing is explained or added, and a text is never an instruction. Bump `TRANSLATE_PROMPT.version`: what an older version left is then offered again.

One request holds up to 25 texts. An answer belongs to its text by `id`. The first of two answers for one id counts, an unknown id is dropped, and an answer that lost a placeholder or made up a number is not used. A text without an answer is asked again by itself (five per run), and when it is left out then too it waits for another model or a later prompt.

### 4.7 The tests are written
Commit **b860ba5e** has them, red on purpose, with small stubs so that each one runs; 44f90a28 takes them back. **To start step 10b: revert 44f90a28.** New: `ownModel.test.ts` (S-51 to S-64), `src/test-utils/translationOn.ts` (the owner said yes), `tests/fixtures/llm/translate.json` (31 made-up texts with good answers in English and Arabic, for a later try with a real model; none was ever called). Changed: the tests of the gate, flow, keys, step, lazy, read, restore, whole sync, product names, wire.

Run 51865692226: 113 tests and one perf test red. What to know before you trust them:
- The rows of "S-54" were red only because a test before them hangs in the old code and blocks the queue. They prove nothing until the code is there.
- Three texts of the table are masked further than I wrote: `TOILETPAP 3LGS 8ROL`, `Boete te laat betaald`, `Dentist check-up at school`. Change the table, not the masking.
- They assume these settings: `translate.mode` (`mine` is on), `translate.engine`, `translate.consent` (`<provider>|<address>`, or `none`), `translate.modelState` (`{ who: '<provider>|<model>|<address>', state, status }`), `translate.modelSilent` (`{ who, until }`), `translate.modelChars.<yyyy-mm>`; and two new functions, `testModel` and `modelState` in `gate.ts`, and `permission(db)`: `on`, `as-received`, `ask` (another provider) or `no-model`. On a restore everything under `translate.` but the names is this phone's own.

### 4.8 Three choices I would make; nobody has ruled on them
1. **Switch off means: as main shows it today.** The app's own word list and product names still help (they send nothing new); only stored translations do not show. "As received" today also hides product names in English and Arabic, and with "off" as the default an update would take those away.
2. **Google's badge and disclaimer stay while the phone holds texts that Google translated**, also after Google is turned off: its terms ask for it wherever such a text shows. A phone that never had Google on never sees them.
3. **With Google chosen and its key working, no AI model is needed**, as built; agenda texts then stay as received.

### 4.9 Texts, drafted in three languages, not in the prototype yet
Prototype first, in `prototype/parts`; then the generators, then the app. The Arabic is mine and nobody has read it.

| English | Dutch | Arabic |
|---|---|---|
| Your own AI model at DeepSeek translates your bank, receipt and agenda texts into the language of the app. (a pattern: the provider's name) | Je eigen AI-model bij DeepSeek vertaalt je bank-, bon- en agendateksten naar de taal van de app. | يترجم نموذج الذكاء الاصطناعي الخاص بك لدى DeepSeek نصوص البنك والإيصالات والأجندة إلى لغة التطبيق. |
| Bank and receipt texts are not sent for translation. Product names are, as before. (S-66) | Bank- en bonteksten worden niet verstuurd voor vertaling. Productnamen wel, zoals eerst. | لا تُرسل نصوص البنك والإيصالات للترجمة. أما أسماء المنتجات فتُرسل كما كانت. |
| What your AI model can read | Wat je AI-model kan lezen | ما يمكن لنموذج الذكاء الاصطناعي قراءته |
| For a translation it gets the words only. In the Assistant the same service gets amounts, days and shop names, and it can lay the two side by side. (S-66) | Voor een vertaling krijgt hij alleen de woorden. In de Assistent krijgt dezelfde dienst bedragen, dagen en winkelnamen, en hij kan die naast elkaar leggen. | للترجمة لا يصله إلا الكلمات. أما في المساعد فتصل إلى الخدمة نفسها المبالغ والأيام وأسماء المتاجر، ويمكنها أن تضعها جنبًا إلى جنب. |
| Payments to people are not sent, unless you made one a fixed cost yourself. They stay as they came in. (M-4; the exception is mine, without it the sentence is untrue) | Betalingen aan mensen worden niet verstuurd, tenzij je er zelf een vaste last van maakte. Ze blijven zoals ze binnenkwamen. | لا تُرسل المدفوعات إلى الأشخاص، إلا إذا جعلت إحداها تكلفة ثابتة بنفسك. تبقى كما وصلت. |
| What the provider does with the texts is in its own terms. Some free plans may learn from them. | Wat de aanbieder met de teksten doet, staat in zijn eigen voorwaarden. Sommige gratis abonnementen mogen ervan leren. | ما يفعله المزوّد بالنصوص مذكور في شروطه الخاصة. وقد تتعلم منها بعض الخطط المجانية. |
| Set up an AI model first | Stel eerst een AI-model in | أعدّ نموذج ذكاء اصطناعي أولًا |
| Your AI model is now at Google Gemini · Nothing is sent until you say yes. It would get the same words as the one before. | Je AI-model staat nu bij Google Gemini · Er wordt niets verstuurd tot je ja zegt. Het krijgt dan dezelfde woorden als het vorige. | نموذج الذكاء الاصطناعي الخاص بك الآن لدى Google Gemini · لا يُرسل شيء حتى توافق. عندها يصله ما كان يصل إلى سابقه. |
| Your AI model does not translate · Nothing is sent until a test works. Look at its name and its key under Answers. (402: The provider asks for credit.) | Je AI-model vertaalt niet · Er wordt niets verstuurd tot een test lukt. Kijk bij Antwoorden naar de naam en de sleutel. (402: De aanbieder vraagt om tegoed.) | نموذج الذكاء الاصطناعي الخاص بك لا يترجم · لا يُرسل شيء حتى ينجح الاختبار. راجع اسمه ومفتاحه في "الإجابات". (402: يطلب المزوّد رصيدًا.) |
| Your AI model did not answer in time · Kompas asks again within the hour. New texts stay as received. | Je AI-model antwoordde niet op tijd · Kompas vraagt het binnen een uur opnieuw. Nieuwe teksten blijven zoals ontvangen. | لم يُجب نموذج الذكاء الاصطناعي الخاص بك في الوقت المناسب · يسأله Kompas مجددًا خلال ساعة. تبقى النصوص الجديدة كما وردت. |
| Optional, with your own Google key | Optioneel, met je eigen Google-sleutel | اختياري، بمفتاح Google الخاص بك |
| Let Google translate first | Google eerst laten vertalen | دع Google يترجم أولًا |
| TypeSafe checks the translations and gets the same words. Your Assistant's provider gets the ones that are doubted. (S-68) | TypeSafe controleert de vertalingen en krijgt dezelfde woorden. De aanbieder van je Assistent krijgt de vertalingen waar twijfel over is. | يتحقق TypeSafe من الترجمات وتصله الكلمات نفسها. ويحصل مزوّد المساعد على الترجمات المشكوك فيها. |
| What Google does with the texts is in its terms for Cloud Translation. Read them before you turn this on. | Wat Google met de teksten doet, staat in de voorwaarden van Cloud Translation. Lees ze voordat je dit aanzet. | ما يفعله Google بالنصوص مذكور في شروط Cloud Translation. اقرأها قبل التشغيل. |
| This does not look like a Google key (S-69) | Dit lijkt niet op een Google-sleutel | هذا لا يبدو مفتاح Google |
| A name Kompas does not know can go along. Add yourself, your family and your children first. | Een naam die Kompas niet kent, kan meegaan. Voeg eerst jezelf, je familie en je kinderen toe. | قد يُرسل اسم لا يعرفه Kompas. أضف نفسك وعائلتك وأطفالك أولًا. |
| Short bank and receipt texts. Amounts, long numbers, addresses and the names Kompas recognises are taken out first. A name it does not know can go along. (M-1) | Korte bank- en bonteksten. Bedragen, lange nummers, adressen en de namen die Kompas herkent, worden er eerst uitgehaald. Een naam die het niet kent, kan meegaan. | نصوص قصيرة من البنك والإيصالات. تُحذف منها أولًا المبالغ والأرقام الطويلة والعناوين والأسماء التي يعرفها Kompas. وقد يُرسل معها اسم لا يعرفه. |

Frames I had in mind: the page Translation on, off without names (how it looks after the update), without a model, another provider, refused, no answer in time, limit, names damaged, no connection; Google's page with a key, without one, refused, limit. For "What is sent": keep main's sentences for TypeSafe and the AI model word for word and put the translation in a second line of the row, so that `known-problems-3` merges without a conflict. The demo's two pages with Google's badge (`tx-detail-commit`, `receipt-detail-mail`) show "Translated by your AI model" then, as the Agenda does.

Also in 10b: the spec, `docs/DECISIONS.md`, `kompas-ui-spec.md` §5.56 and the note in `config/translate.json`. The hand-back of 10b has pictures of both pages in three languages.

## 5. After 10b

**9c, the other places that show a received text.** The shop page's "often bought" (`useStoreDetail.ts:135`): the translation for the lines without a product. Notifications and Inbox rows about an agenda item: the shown title at the two readers (`useInbox.ts`, `Scheduler.ts`). One statement each. The page with e-mail senders keeps mail subjects as received.

**Task 11, corrections.** The sheet `sh-translation-edit`; a tap on the bank text; "Edit translation" on the agenda item and in `sh-item-edit` (a receipt line has no other way in).
- An edit is the owner's word: never overwritten by a later run, never sent to anyone, and in the backup.
- "Restore automatic" also removes a `none` row, and must ask for a bank text itself: the step only looks at rows without `text_source`, whatever the comment at `restoreAutomatic` says.
- The sheet waits until the page has read again before it closes.

**Task 12, search, clean-up and the gate.** The clean-up comes before any merge: from the moment something can be translated, these leave the text in the table.
- Deleting an agenda item from a mail, an item the owner edited (the mail's own title), and an item merged as a double. Best: drop each `agenda_text` row that no mail item on the phone has any more. The app promises that a deleted text does not stay on the phone.
- "Reset everything" clears the table; reset of bank clears `tx_text`, receipts `receipt_line` and `order_line`, mail `order_line` and `agenda_text`. Keep history: `pruneTranslations`.
- Search finds a transaction and a receipt (Money → Receipts too) by its translation and by its original.
- The Assistant's tools never read the new columns.
- One test compares the six received columns byte by byte after step, page request, edit, restore, language change and reset: `description_raw`, `receipt_items.name`, `tasks.title`, `tasks.summary`, `raw_json`, `raw_source`.
- Small ones from the earlier review: leave out receipts with a line of `kind_source = 'manual'` in the step; split `J. Bakker/As` on `/`, `&` and `+` in the company rule.
- Docs: `docs/model.md`, `docs/classifier.md`, a new `docs/translate.md`, README (names Google Translate with its link), `docs/DECISIONS.md`, `docs/STATUS.md`.

## 6. The owner

**Hears before the merge**
1. Kompas takes out the names, amounts and account numbers it recognises, but the words stay: rent, a fine, the hospital, a debt, and what was bought. A name it does not know can go along.
2. The service that translates also answers in the Assistant and can lay the words beside the amounts and days it gets there. What it does with them is in its own terms; some free plans learn from them.
3. Payments to people are not sent; those texts stay as they came in, unless the owner made the payment a fixed cost.
4. Their own name, their family and children go on the list before the switch goes on, each in Latin and in Arabic script. What was sent cannot be called back.
5. From Android 13 the card of Kompas in the list of recent apps is empty, on purpose.

**Does, after the merge (S-58)**: writes the names, turns the switch on with their own model, and looks at ten texts. The six steps at Google are only for who wants Google too: a project with billing, the Cloud Translation API, a key limited to that API, a cap of 20,000 characters a day and a budget warning, then paste the key. They stand on the page, in three languages.

**May decide**: the three choices in 4.8, and the Arabic of 4.9.

## 7. Not proven
- Nothing was ever sent to the real Google, a real AI model or TypeSafe: every test has a made-up server. How good the translations are, and how a real model treats the placeholders, nobody knows.
- Nothing ran on a real phone; the emulator is Android 15.
- The rules of the masking ran in Node, not in the phone's own engine (Hermes).
- Whether a real bank writes its lines as the tests do. Texts of banks other than ABN AMRO have no rule and stay as received.
- What still slips through the masking, by design: a first name that is also an ordinary word, a name in small letters that nothing marks, and every name on a line in capitals without a sign.
- At 200 % text size the Agenda sheet was looked at in the browser only.

## Runs
https://github.com/MohamedEDwedar/kompas/actions/runs/<number>. The app's code of every row but the last is that of 57cf88c4: what came after it is the tests of 10b (put in and taken back), temporary workflows (removed) and documents.

| Run | On | Result |
|---|---|---|
| 51866343607, 51866380735, 51867487503 | 44f90a28, the commit after it, and 34d22bc6 (this file) | migrations match the schema; 8,419 tests passed, 3 skipped; perf 174; time zones 5; no drift; red only for "every screen done", the four frames of section 2 |
| 51866380602 | the same code | visual test: 671 passed, 4 skipped. The Agenda, Past, Today and the sheet of an item looked at in three languages, the sheet also at 200 % |
| 51866363768 | 44f90a28 | emulator (Android 15): 76 of 76 steps. The app before Clarity C6 is updated with migration 0047, its rows are unchanged; the Agenda opened in English and Arabic |
| 51865692226 | b860ba5e | the tests of 10b, red on purpose (4.7) |

Seen at 200 % in Arabic on that sheet: a long place name is cut off at its start. The row is older than this branch (`KvRow`); not touched.
