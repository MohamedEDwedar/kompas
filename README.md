# Kompas

A personal budget app for one household (Expo / React Native, Android first). Everything is stored on the
phone in SQLite; nothing runs on a server of ours. See `AGENTS.md` for how UI work is done and
`docs/DECISIONS.md` for the decisions behind each phase.

## Commands

- `npm test` · `npx tsc --noEmit` · `node tools/design-sync/check-drift.mjs` — unit tests, types, design drift
- `npm run web` — the demo in a browser (the visual gate); the real app runs on Android
- `npx tsx tools/llm-eval.ts --task categorise|receipt|items|all …` — AI accuracy against the fixtures

## What leaves the phone

| Host | When | What |
|---|---|---|
| `api.enablebanking.com` (+ your bank's login page) | bank sync, connecting a bank | a signed request per account; your bank data comes back |
| the AI provider you chose (DeepSeek, OpenAI, …) | categorising, receipts, items | merchant names, item names, receipt photos — never IBANs or balances |
| none else | | backups go to a folder you pick; nothing is sent anywhere |

## Connecting a bank (Enable Banking)

1. At enablebanking.com create a **Restricted Production** application (own accounts only) with
   `kompas://bank/callback` as its redirect URL, and download its private key (PEM).
2. In Kompas: Instellingen → Banken → Bank toevoegen → fill in the application ID and paste the key.
   The app checks them with Enable Banking before storing them (keystore + encrypted file).
3. Pick your bank, sign in there, choose the accounts. Kompas syncs when it opens, when you return to it
   and when you pull down on Vandaag — at most once per 3 hours per account, 4 times a day.

## If the phone is lost

1. Wipe it with Google's Find My Device.
2. Revoke Kompas's access at your bank (ABN AMRO: Internet Bankieren → Instellingen → Gekoppelde apps).
3. Restore on a new phone from your latest backup file (Instellingen → Back-up → Herstellen).
