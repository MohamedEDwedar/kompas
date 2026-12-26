# Emulator smoke test

Jest and the browser suite never run the app on Android. This does, on an emulator (API 35, x86_64) on GitHub Actions:
`.github/workflows/android-smoke.yml`. It runs on a pull request that changes the workflow or this folder, and by hand:
Actions → Android smoke → Run workflow (from `main` once it is merged), or `gh workflow run android-smoke.yml --ref <branch>`.
`old_ref` takes another older version (a full commit SHA) to update from.

The result is the run's summary (one line per step) and the artifact `emulator-smoke`: a screenshot of every step,
`logcat.txt`, the app's own log (`app-log/`), what Android recorded of how the app ended (`exit-info.txt`), and for a failed
step what was on the screen (`<step>.xml`). A failure does not stop the run; steps that need the failed one are skipped, and
a skipped step also makes the run red.

## What it proves
1. **Update.** The older version (`e023d23c`, main before Clarity C7 and the shopping totals) is installed and started. A reminder with a date, a fixed cost and a
   cash payment are typed in through its screens. Then `put_data()` writes a household into its database, because nothing on an
   emulator can bring one in: eight months of payments, a salary that came five days early, a rent of payday that went off the
   day before, a goal with a monthly amount that was moved and filed under Savings, a quarterly bill, a yearly bill still due in
   this period, two yearly costs that are only set aside for, an order paid later, and a wish that is due in two days. The next payday lies in the coming week. Left to
   spend with the lines of its explanation, "Fixed costs still to pay", every row of Due and the notices are read. The new version
   is installed over it (`adb install -r`), starts, and shows the reminder and the fixed costs; the database has the columns of
   migration 0046, passes SQLite's integrity check and holds the same rows (the cash payment is checked there only: no page lists
   one). The same figures are read again and must all be the same: who has no wish sees no difference. Once cleared, the
   notices of a rent at risk, a salary and savings that were not seen do not come, for everything was paid.
   Then "Can I afford it?" is opened from Today and asked for a thing of € 5.000: there is no answer before the amount, the answer
   starts from Today's own Left to spend, and the saving plan it offers is stored. After the rent of the next payday Due then
   leaves less by what the plan puts aside that day. The wish shows its plan, and the plan is stopped there.
   A thing of € 45 is bought and undone, one of € 60 is bought: Left to spend falls by exactly that. Its payment is put in the database under the name of
   a shop; the Inbox asks whether that was it, and after Yes it counts once. A thing that fits is saved as a wish and comes up after a week.
   Of the notices the phone has planned, the file of expo-notifications is read: before the update the wish's notice has its name, after the first
   start it has not. That they go off is not seen.
   A question to the Assistant goes as far as the network, where nobody answers: that shows that the codes for the names of people run in the
   phone's engine.
2. **Shopping lists on real data, without an AI key.** `put_lists()` writes two lists of five products and two receipts, of Lidl
   and PLUS, into the new version's database. The first list compares those two, which are asked nothing: the page names Lidl
   as the cheapest found, for the list and for a product both shops have, but not for one that PLUS only has on a guess, says
   nothing once the list was changed, and names it again after the next check;
   a plan is chosen and dropped, and the Shopping page has the shop. The second list has Albert Heijn on it, **which is really
   asked** about the five products, as the app asks it without an account. Whether it answers is not up to this test: either the
   page says that few prices count without a key, and "This is it" is taken back with "Change", tapped again and kept in the
   database, or it says that Albert Heijn did not answer. The Shopping page and both lists open once more in Dutch and in Arabic
   at the largest text of Android's settings (200 %).
3. **Demo.** Demo mode is switched on in Settings → Diagnostics. The main pages open and show texts and amounts of the
   demo data, and Android's back key returns from a pushed page to where it came from. Can I afford it?, Wishes, Due, the yearly fixed costs, a
   shopping list and its plans open once more at the largest text of Android's settings (200 %), with every part of Today to be looked at. A shopping list shows where its shops' prices come from and its prices
   after a check, in English and in Arabic (the demo asks no shop). Then the language is switched to Arabic on the real data,
   Can I afford it?, Due and the yearly fixed costs open at 200 % there too, and the main pages open in Arabic, mirrored. What Settings → Assistant says is sent
   stands below the fold of its frame, so it is read here, in English and in Arabic.
4. **No crash.** No fatal exception, native crash, ANR or unhandled JavaScript error of the app in the log, in either
   version. An error the app caught and logged itself is listed in the summary and does not fail the run. As a control,
   the app is crashed on purpose at the very end (`logcat-control.txt`), to show that the check sees a crash.

## What it does not prove
- Anything that needs an account or a device: bank, mail and shop logins, the camera, sharing between phones, a backup to a
  file, notifications that arrive (the permission is granted beforehand, so Android's question is not seen either).
- An update of a real database: the one here is small and made up. Nor the owner's signing key or the arm64 APK: both APKs
  here are x86_64 and signed again with a key made in the run.
- How it looks. It reads texts, so cut-off text or a wrong colour is only seen by looking at the screenshots.
- The on-screen keyboard: it is switched off, so what it covers is not tested.
- A rejected promise nobody handled: a release build of React Native does not log it.
- Speed: the emulator draws in software.

## By hand
With an emulator running (a "Google APIs" image, not "Google Play": the test reads the app's database as root) and two
x86_64 APKs signed with the same key (`sign.sh` does that, it needs `ANDROID_HOME` and a JDK):

    python3 tools/emulator-smoke/smoke.py --old old.apk --new new.apk --out smoke-out

It removes the app and its data from the emulator first, and refuses a real phone. It needs Python 3.10 and `adb`, nothing else.

## Pinned
The actions by commit; the emulator (37.3.10) and the system image (API 35, revision 9) by version and SHA-1 in
`emulator.sh`, from Google's own repository manifests (`dl.google.com/android/repository/repository2-3.xml` and
`sys-img/google_apis/sys-img2-3.xml`). Both APKs are kept in the Actions cache by the hash of the app's sources, so a run that
only changes the test does not build again.

## Changing it
Every step is in `walk()` in `smoke.py`; `device.py` is the adb part. A step finds things by `testID` (Android's resource id),
by accessibility label or by visible text, and waits until they stand still; there are no fixed waits for a screen to load.
When a text on a page changes in the prototype, change it here as well. Demo amounts come from `src/data/demo/`.
