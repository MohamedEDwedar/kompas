# Kompas

A personal budget app for one household (Expo / React Native, Android first). Everything is stored on the
phone in SQLite; nothing runs on a server of ours. See `AGENTS.md` for how UI work is done and
`docs/DECISIONS.md` for the decisions behind each phase.

## Commands

- `npm test` · `npx tsc --noEmit` · `node tools/design-sync/check-drift.mjs` — unit tests, types, design drift
- `npm run web` — the demo in a browser (the visual gate); the real app runs on Android
- `npx tsx tools/llm-eval.ts --task categorise|receipt|items|all …` — AI accuracy against the fixtures

## Installing on the phone

Every push to `main` runs the **Android APK** workflow (Actions → Android APK, or "Run workflow" by hand).
It publishes a pre-release named "Kompas build N" with `kompas-<commit>.apk` attached.

1. On the phone, open the repository's **Releases** page and pick the newest "Kompas build".
2. Tap the `.apk`. When Android asks, allow the browser to install unknown apps.
3. Install, then open Kompas. It starts with an empty database; switch demo data on in Settings → Diagnose to look around.

**Keeping data across builds.** Without a signing key every build is signed with a different debug key, so a
newer APK only installs after the old one is uninstalled. That uninstall deletes the data, so make a backup
first (Settings → Back-up). To install updates in place, add a key once as repository secrets:
`ANDROID_KEYSTORE_BASE64` (the `.jks` file, base64), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
`ANDROID_KEY_PASSWORD`. Make it with:
`keytool -genkeypair -v -keystore kompas.jks -alias kompas -keyalg RSA -keysize 2048 -validity 10000`.
Keep the `.jks` outside the repository. The first build signed with it still needs one uninstall.

## What leaves the phone

| Host | When | What |
|---|---|---|
| `api.enablebanking.com` (+ your bank's login page) | bank sync, connecting a bank | a signed request per account; your bank data comes back |
| `api.typesafe.ai` (TypeSafe Jev, only with a key under Instellingen → AI → Snel sorteren) | sorting: categories, receipt lines, the pay-later check, the store checks of each sync (Winkels), what a question to the Assistant is about, and the mail check when switched on | merchant and item names — for a payee keyed by its account number (a transfer or direct debit) no name at all, just two cleaned description samples; for the pay-later check two cleaned description samples (IBANs and names stripped) with the latest dates and amounts; for the mail check the sender (without the address's local part), the subject and the first 600 cleaned characters; for the Assistant your question, with a code in place of a person's name; for Winkels (store matching, payee type, a store's best name and label) store names, categories, dates and amounts, and item kinds — a name that may be a private person's (a transfer payee without a legal form) is withheld — never IBANs |
| the AI model you chose (DeepSeek, Gemini, OpenAI, …) | chat, explanations, a store's insight line, reading receipts and mail, and sorting without a TypeSafe key, when TypeSafe fails, or below its confidence | merchant names with cleaned description samples and typical amounts, item names and prices, receipt photos, the first 4,000 cleaned characters of any mail the mail check flagged as an appointment or action (whoever sent it), cleaned mail from senders you chose, for chat and explanations the figures the question needs, in chat with a code such as `[p-1]` in place of the name of a person or of a payee that may be one (you read the name; a name on no list, or in a text you typed, can still go along), and for a store's insight line in Winkels its name (withheld when it may be a private person's), this period's and its monthly average spend, and its top item kinds — never IBANs |
| `api.ah.nl`, `www.lidl.nl`, `coupons.lidlplus.com`, `www.jumbo.com`, `raw.githubusercontent.com`, `api.github.com` (shopping list, Check prices) | when you press Check prices on a list, one store at a time | the product words of a list item, as you would type them in the store's own search box (no account data besides the store login you already gave; AH prices use an anonymous token). The Checkjebon price file is downloaded **whole** (2.3 MB on the wire, only when it has changed, asked at most once a day, on Wi-Fi only) and searched on the phone; `api.github.com` is then asked when that file was last changed, which says nothing about you. Prices found are cached on the phone (6 hours per search; quotes older than 30 days are deleted; a price in the file that last changed more than 14 days ago is not used). Your own receipts of the last 90 days are a price source too: they are read on the phone, and their lines go to no shop and to no classifier for this. The classifier (TypeSafe Jev, else your model) receives item names, units and sizes to match words and judge whether a product found at a shop is the same kind. Details: `docs/stores.md` (Prices) |
| Google Drive or OneDrive (household sharing, off until the carrier is set up and chosen) | when the phones sync a household | only encrypted `.kch` files in a folder the household shares; the provider cannot read them |
| a messenger or any app you pick (household sharing, share file) | when you press Send changes | one encrypted `.kompas` file; it opens only on a phone that holds the household key |
| the other phones of your household on the same Wi-Fi ("Sync now nearby": built, off until the owner's two-phone check) | when you tap it | encrypted change batches only, between phones that hold the household key; a stranger on the network learns only a short hash of the household id. Android permissions: `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE`, `NEARBY_WIFI_DEVICES` |
| none else | | backups go to a folder you pick; nothing is sent anywhere |

"Cleaned" mail text has e-mail addresses, phone numbers, IBANs, BSN-like numbers, the name after a greeting
("Beste …,") and a Dutch postcode with the street and house number before it masked; other names and details in
the body can still reach TypeSafe and the model. For a flagged mail's task the greeting name and the address go to
the model as numbered placeholders (`[naam-1]`, `[adres-1]`) and are put back on the phone, so the saved task still
shows the place.

Household sharing is end to end encrypted and nothing goes to a Kompas server: the phones exchange encrypted change
records themselves. What a record may hold, Private items, shared costs and settle-ups (amounts and member names, never an IBAN) and the live set-up are in `docs/sharing.md`.

## Connecting a bank (Enable Banking)

1. At enablebanking.com create a **Restricted Production** application (own accounts only) with
   `https://mohamedrdwedar.github.io/kompas-bank/callback/` as its redirect URL, and download its private key (PEM).
2. In Kompas: Instellingen → Banken → Bank toevoegen → fill in the application ID and paste the key.
   The app checks them with Enable Banking before storing them (keystore + encrypted file).
3. Pick your bank, sign in there, choose the accounts. Kompas syncs when it opens, when you return to it
   and when you pull down on Vandaag — at most once per 3 hours per account, 4 times a day.

## Connecting Gmail

1. Set up the fixed signing key first (see "Keeping data across builds"): Google ties the app to its SHA-1,
   and an unsigned build gets a new key every time.
2. Google Cloud console → APIs & Services: enable the **Gmail API**; on the **OAuth consent screen** add your
   address as a user, scope `gmail.readonly`, then **Publish app** (in "Testing" the login expires after 7 days;
   for your own use Google shows an "unverified app" warning you can pass).
3. Credentials → Create credentials → **OAuth client ID**, type **Android**: package `nl.kompas.app`, and the
   SHA-1 from `keytool -list -v -keystore kompas.jks -alias kompas`. Under Advanced settings, enable the custom
   URI scheme. The app returns on `nl.kompas.app:/auth/mail-callback`.
4. Put the client ID in `config/mail.json` → `gmail_api.clientId` (not a secret), push, and install the new APK.

## If the phone is lost

1. Wipe it with Google's Find My Device.
2. Revoke Kompas's access at your bank (ABN AMRO: Internet Bankieren → Instellingen → Gekoppelde apps).
3. Restore on a new phone from your latest backup file (Instellingen → Back-up → Herstellen).
