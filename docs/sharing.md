# Sharing carriers: live set-up

Task 16 polishes this page. Until then it holds what the owner must do before the Drive carrier can be switched on.

## Google Drive (owner-gated; `config/sharing.json` -> `drive.enabled` stays false until step 4 passes)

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
- Mount `<PickerHost />` (src/sharing/carriers/drive/PickerHost.tsx) once at the app root before enabling.

# Sharing

## OneDrive carrier: first live step (owner)

The OneDrive carrier is built and tested against fakes and documented-shape fixtures (Microsoft Graph v1.0 docs, not recorded). It stays `enabled: false` in `config/sharing.json` until this is done.

1. Register an Entra app: supported account types "personal Microsoft accounts and work/school accounts", platform "Mobile and desktop" (public client, no secret), redirect URI `nl.kompas.app:/auth/share-callback` (the PKCE flow in `src/sharing/carriers/oauth.ts`).
2. Delegated permissions: `Files.ReadWrite`, `offline_access`, `User.Read`. Not `Files.ReadWrite.AppFolder` (private to one user, cannot be shared).
3. Put the application (client) id in the `onedrive` carrier entry of `config/sharing.json` (`clientId`) (separate from the mail-only `graph.clientId` in `config/mail.json`).
4. Live check with two Microsoft accounts: creator makes the folder and invites the second account; joiner opens the link; both put, list and get a batch. Confirm the path-addressing under `/shares/{id}/driveItem:/path:` works for the joiner (documented, not yet seen live).
5. Then set `enabled: true` on that entry.
