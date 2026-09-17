# Kompas Phase 1 — CAMT import, categorisation, manual backup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Real bank data on the phone: CAMT.053 files import idempotently, every transaction gets a merchant key and a category (seed rules first, the owner's LLM for the rest, cached as rules), category edits re-apply as rules, and an encrypted backup can be written to a folder and restored on a wiped install.

**Architecture:** Pure parsing and normalisation in `src/integrations/camt/` and `src/normalise/` (no I/O), repositories in `src/data/repos/`, one OpenAI-compatible adapter in `src/integrations/llm/`, and a `postProcessNew(ids)` pipeline in `src/app/sync/postProcess.ts` that Phase 5's `SyncOrchestrator` will call as its step 4. Screens built in D3 (Settings → Import / AI / Backup / Diagnostics, the ProviderPicker and AiTest sheets, the restore dialog) keep their rendering; their demo-only handlers are replaced by these services. Demo mode is untouched: `session.demo` keeps `kompas-demo.db`.

**Tech Stack:** fast-xml-parser, `@noble/hashes` (sha256, scrypt) and `@noble/ciphers` (AES-256-GCM) — pure JS, run in Jest and RN alike; zod; expo-secure-store; expo-document-picker; expo-file-system (Storage Access Framework); drizzle-orm migrations (`0001_phase1.sql`).

**Spec:** `docs/superpowers/specs/2026-09-17-kompas-app-design.md` §5, §6 (Phase 1); `kompas-phone-spec.md` §8.1, §10.1–§10.2, §10.4, §13.1–§13.2, §4.2/§4.2a, §16.1–§16.3, §17 Phase 1, §18; `kompas-build-spec.md` §27.1–§27.2, §27.6.

## Global Constraints

- Owner decisions (`docs/DECISIONS.md` #5, #6): the default preset is DeepSeek and the owner has a key; the backup folder is a Google Drive folder chosen via the Android folder picker, images excluded, passphrase remembered in SecureStore. The Settings screens keep the other presets and options selectable.
- Names of repositories, hooks, composers or engine helpers that this plan uses but no earlier plan defines are created in the task that first uses them, with the signature given at the use site, in the module named there; do not invent a different name for the same thing.
- Stage 0 interfaces are the contract: `schema` (`src/data/schema.ts`), `getDb()`/`openDb()` (`src/data/db.ts`), `useSession` (`src/state/session.ts`), `getClock()`/`useClock()` (`src/lib/clock.ts`), `log` (`src/lib/log.ts`), `t()`/`tr()` and `src/i18n/compose.ts`, `useOverlay` (`src/state/overlay.ts`, D1). Repos take `db: Db` first and return plain objects.
- Money: integer cents parsed from the CAMT string by splitting on `.` — never `parseFloat`. Dates `yyyy-MM-dd`, timestamps ISO-8601 UTC from `getClock()`.
- Data minimisation (phone spec §4.2): the categorise call sends merchant keys, ≤2 truncated samples with IBANs and person names stripped, typical amount and count. Never IBANs, account-holder names, raw dumps.
- Every LLM call: `temperature: 0`, schema in the prompt, "Return only JSON. No prose, no markdown fences.", zod validate, one retry with the validator error, then `needs_review` (build spec §27.1). Every stored LLM result carries `prompt_version`.
- Secrets (API keys, backup passphrase) live only in expo-secure-store; never in `settings`, logs or backups.
- No hex/rgb literals outside `theme/`; no inline user-facing text; drift check and the visual test stay green (`npm run drift`, `npm run visual`) — this phase changes no screen layout.
- `src/normalise/` and `src/integrations/camt/parser.ts` import nothing from `src/data/`, React or Expo.
- Commit after every task with the attribution lines from the session's system reminder.

## File structure created by this phase

```
tests/fixtures/camt/                      bea.xml · incasso.xml · overboeking-in.xml · overboeking-out.xml · gea.xml · batch.xml · no-counterparty.xml · ns08.xml · full-month.xml
tests/fixtures/llm/categorise/            merchants.json (20 inputs + expected) · response-ok.json · response-bad-then-ok.json
src/integrations/camt/parser.ts           parseCamt(xml) → ParsedStatement[]
src/integrations/camt/__tests__/parser.test.ts
src/lib/hash.ts                            sha256Hex(s)
src/normalise/merchant.ts                  merchantKey(), displayNameFrom()
src/normalise/__tests__/merchant.test.ts
src/data/seed/taxonomy.json                categories (phone spec §10.4) with keys and Dutch names
src/data/seed/merchant-rules.json          ~80 seed rules
src/data/seed/index.ts                     seedTaxonomyAndRules(db)
src/data/migrations/0001_phase1.sql        corrections table, llm_calls table, transactions.prompt_version, merchant_rules.prompt_version
src/data/repos/import.ts                   upsertAccount(), insertTransactions() (INSERT OR IGNORE), recordSyncRun()
src/data/repos/rules.ts                    getRules(), upsertRule(), applyRuleToRows(), recordCorrection()
src/data/repos/transactions.ts (modify)    setCategory(), listUncategorised(), listNeedsReview()
config/providers.json                      presets (DeepSeek, Gemini, OpenAI, custom)
src/integrations/llm/providers.ts          loadPresets(), listModels(baseUrl, key)
src/integrations/llm/secrets.ts            getApiKey(providerId), setApiKey()
src/integrations/llm/settings.ts           getTaskConfig(task), setTaskConfig()
src/integrations/llm/openaiCompatible.ts   complete(task, messages, opts)
src/integrations/llm/prompts/categorise.v1.ts
src/integrations/llm/tasks/categorise.ts   categoriseMerchants(db, keys)
src/integrations/llm/__tests__/            adapter.test.ts · categorise.test.ts
src/app/sync/postProcess.ts                postProcessNew(db, ids)  ← Phase 5 SyncOrchestrator step 4
src/app/import/importCamt.ts               importCamtFiles(uris, onProgress)
src/app/backup/BackupService.ts            exportBackup(), restoreBackup(), listBackups()
src/app/backup/crypto.ts                   encrypt(), decrypt(), deriveKey()
src/app/backup/__tests__/crypto.test.ts
src/lib/logFile.ts                         rolling file sink for src/lib/log.ts
tools/llm-eval.ts                          node script: accuracy per task per provider
src/hooks/useImport.ts · useAiSettings.ts · useBackup.ts · useDiagnostics.ts
src/screens/SettingsImport.tsx (modify) · SettingsAI.tsx · SettingsBackup.tsx · SettingsDiagnostics.tsx · SettingsLog.tsx
src/components/sheets/ProviderPicker.tsx (modify) · AiTest.tsx · CategoryPicker.tsx (wire setCategory)
docs/DECISIONS.md (append)
```

---

### Task 1: CAMT.053 fixtures and parser

**Files:**
- Create: `tests/fixtures/camt/*.xml` (9 files), `src/integrations/camt/parser.ts`, `src/integrations/camt/__tests__/parser.test.ts`, `src/lib/hash.ts`
- Install: `npm i fast-xml-parser @noble/hashes @noble/ciphers`

**Interfaces:**
- Produces:
  ```ts
  export interface ParsedEntry { iban: string; bookingDate: string; valueDate: string | null; amountCents: number; currency: string; counterpartyName: string | null; counterpartyIban: string | null; descriptionRaw: string; externalRef: string | null; needsReview: boolean }
  export interface ParsedStatement { iban: string; currency: string; namespace: string; entries: ParsedEntry[]; closingBalanceCents: number | null; closingBalanceDate: string | null }
  export function parseCamt(xml: string): ParsedStatement[];           // throws CamtError('not-camt053' | 'malformed') — never returns partial data silently
  export function amountToCents(s: string): number;                    // '1234.56' → 123456, '12' → 1200, '0.5' → 50; throws on anything else
  export function dedupeHash(e: ParsedEntry): string;                  // sha256 of iban|bookingDate|amountCents|externalRef ?? (counterpartyIban|first 80 chars of normalised description)
  // src/lib/hash.ts
  export function sha256Hex(s: string): string;
  ```

- [ ] **Step 1: Write the fixtures**

Each file is a minimal but valid CAMT.053 document. `bea.xml` (namespace `urn:iso:std:iso:20022:tech:xsd:camt.053.001.02`):
```xml
<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
  <BkToCstmrStmt>
    <GrpHdr><MsgId>CAMT053-1</MsgId><CreDtTm>2026-09-13T06:00:00</CreDtTm></GrpHdr>
    <Stmt>
      <Id>1</Id><Acct><Id><IBAN>NL00ABNA0000001234</IBAN></Id><Ccy>EUR</Ccy></Acct>
      <Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">1812.40</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-09-12</Dt></Dt></Bal>
      <Ntry>
        <Amt Ccy="EUR">67.42</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts>
        <BookgDt><Dt>2026-09-12</Dt></BookgDt><ValDt><Dt>2026-09-12</Dt></ValDt>
        <AcctSvcrRef>8H2K3L0001</AcctSvcrRef>
        <NtryDtls><TxDtls><RmtInf><Ustrd>BEA, Betaalpas   ALBERT HEIJN 1633 VEGHEL,PAS123   NR:8H2K3L, 12.09.26/14:31   VEGHEL</Ustrd></RmtInf></TxDtls></NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>
```
The others vary one thing each: `incasso.xml` (`SEPA Incasso algemeen doorlopend … Naam: Ziggo Services BV … Kenmerk: …`, `Cdtr/Nm` = `Ziggo Services BV`, `CdtrAcct/Id/IBAN`), `overboeking-in.xml` (CRDT 2450.00, `Dbtr/Nm` = `Werkgever B.V.`, `DbtrAcct` IBAN), `overboeking-out.xml` (DBIT 1150.00 to `Woningstichting`), `gea.xml` (`GEA, Betaalpas   GELDMAAT VEGHEL,PAS123 …`), `batch.xml` (one `Ntry` 56.20 with two `TxDtls` each carrying its own `Amt` 52.00 and 4.20), `no-counterparty.xml` (only `AddtlNtryInf`, no `RltdPties`), `ns08.xml` (same as bea but namespace `camt.053.001.08` and `Sts/Cd` instead of `Sts`), `full-month.xml` (31 entries across 2 IBANs for the idempotency and import tests; include the amounts that reproduce the Stage 0 fixture's 24 Aug – 13 Sep rows).

- [ ] **Step 2: Write the failing tests**

```ts
import fs from 'node:fs'; import path from 'node:path';
import { parseCamt, amountToCents, dedupeHash } from '../parser';
const fx = (n: string) => fs.readFileSync(path.join(__dirname, '../../../../tests/fixtures/camt', n), 'utf8');

test('amountToCents never uses floats', () => {
  expect(amountToCents('1234.56')).toBe(123456); expect(amountToCents('12')).toBe(1200); expect(amountToCents('0.5')).toBe(50);
  expect(() => amountToCents('1,5')).toThrow();
});
test('BEA card payment: debit negative, description from Ustrd, ref from AcctSvcrRef', () => {
  const [s] = parseCamt(fx('bea.xml'));
  expect(s.namespace).toBe('camt.053.001.02'); expect(s.iban).toBe('NL00ABNA0000001234'); expect(s.closingBalanceCents).toBe(181240);
  const e = s.entries[0];
  expect(e.amountCents).toBe(-6742); expect(e.externalRef).toBe('8H2K3L0001'); expect(e.descriptionRaw).toContain('ALBERT HEIJN 1633');
  expect(e.counterpartyName).toBeNull();
});
test('incasso: creditor name and IBAN on a debit', () => {
  const e = parseCamt(fx('incasso.xml'))[0].entries[0];
  expect(e.counterpartyName).toBe('Ziggo Services BV'); expect(e.counterpartyIban).toMatch(/^NL/);
});
test('credit: debtor is the counterparty', () => {
  const e = parseCamt(fx('overboeking-in.xml'))[0].entries[0];
  expect(e.amountCents).toBe(245000); expect(e.counterpartyName).toBe('Werkgever B.V.');
});
test('batch entry with per-TxDtls amounts → one row each', () => {
  const es = parseCamt(fx('batch.xml'))[0].entries;
  expect(es.map((e) => e.amountCents)).toEqual([-5200, -420]); expect(es.every((e) => !e.needsReview)).toBe(true);
});
test('no counterparty → description from AddtlNtryInf, not review', () => {
  const e = parseCamt(fx('no-counterparty.xml'))[0].entries[0];
  expect(e.descriptionRaw.length).toBeGreaterThan(0); expect(e.counterpartyName).toBeNull();
});
test('namespace .08 parses the same', () => { expect(parseCamt(fx('ns08.xml'))[0].entries[0].amountCents).toBe(-6742); });
test('not a camt.053 → CamtError', () => { expect(() => parseCamt('<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03"/>')).toThrow('not-camt053'); });
test('dedupe hash is stable and uses the ref when present', () => {
  const e = parseCamt(fx('bea.xml'))[0].entries[0];
  expect(dedupeHash(e)).toBe(dedupeHash({ ...e, descriptionRaw: 'changed' }));
  expect(dedupeHash({ ...e, externalRef: null })).not.toBe(dedupeHash({ ...e, externalRef: null, descriptionRaw: 'changed' }));
});
```

- [ ] **Step 3: Run** → `npx jest src/integrations/camt` → FAIL.

- [ ] **Step 4: Implement**

`src/lib/hash.ts`:
```ts
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
export const sha256Hex = (s: string) => bytesToHex(sha256(utf8ToBytes(s)));
```

`src/integrations/camt/parser.ts`:
```ts
import { XMLParser } from 'fast-xml-parser';
import { sha256Hex } from '@/lib/hash';

export class CamtError extends Error { constructor(public code: 'not-camt053' | 'malformed', detail?: string) { super(code + (detail ? `: ${detail}` : '')); } }
export interface ParsedEntry { iban: string; bookingDate: string; valueDate: string | null; amountCents: number; currency: string; counterpartyName: string | null; counterpartyIban: string | null; descriptionRaw: string; externalRef: string | null; needsReview: boolean }
export interface ParsedStatement { iban: string; currency: string; namespace: string; entries: ParsedEntry[]; closingBalanceCents: number | null; closingBalanceDate: string | null }

export function amountToCents(s: string): number {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(s).trim());
  if (!m) throw new CamtError('malformed', `amount ${s}`);
  return Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
}
const arr = <T>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);
const txt = (x: unknown): string | null => (x == null ? null : typeof x === 'object' ? String((x as any)['#text'] ?? '') : String(x));

export function parseCamt(xml: string): ParsedStatement[] {
  const doc = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', removeNSPrefix: true, parseTagValue: false }).parse(xml);
  const ns = doc?.Document?.['@xmlns'] ?? '';
  const nsm = /camt\.053\.001\.(\d+)/.exec(ns);
  if (!nsm) throw new CamtError('not-camt053', ns);
  const stmts = arr(doc.Document?.BkToCstmrStmt?.Stmt);
  if (!stmts.length) throw new CamtError('malformed', 'no Stmt');
  return stmts.map((st: any) => {
    const iban = txt(st.Acct?.Id?.IBAN); if (!iban) throw new CamtError('malformed', 'no IBAN');
    const currency = txt(st.Acct?.Ccy) ?? 'EUR';
    const clbd = arr(st.Bal).find((b: any) => txt(b.Tp?.CdOrPrtry?.Cd) === 'CLBD');
    const entries: ParsedEntry[] = [];
    for (const n of arr(st.Ntry)) {
      const sign = txt(n.CdtDbtInd) === 'DBIT' ? -1 : 1;
      const bookingDate = txt(n.BookgDt?.Dt) ?? txt(n.BookgDt?.DtTm)?.slice(0, 10); if (!bookingDate) throw new CamtError('malformed', 'no BookgDt');
      const valueDate = txt(n.ValDt?.Dt);
      const externalRef = txt(n.AcctSvcrRef);
      const details = arr(n.NtryDtls).flatMap((d: any) => arr(d.TxDtls));
      const perTx = details.length > 1 && details.every((d: any) => d.Amt != null);
      const rows = perTx ? details : [details[0] ?? {}];
      for (const d of rows) {
        const amt = perTx ? amountToCents(txt(d.Amt)!) : amountToCents(txt(n.Amt)!);
        const p = d.RltdPties ?? {};
        const party = sign < 0 ? p.Cdtr : p.Dbtr; const pacct = sign < 0 ? p.CdtrAcct : p.DbtrAcct;
        const ustrd = arr(d.RmtInf?.Ustrd).map(txt).filter(Boolean).join(' ');
        const descriptionRaw = [ustrd, txt(n.AddtlNtryInf)].filter(Boolean).join(' · ').trim();
        entries.push({ iban, bookingDate, valueDate, amountCents: sign * amt, currency, counterpartyName: txt(party?.Nm) ?? null, counterpartyIban: txt(pacct?.Id?.IBAN) ?? null, descriptionRaw, externalRef: perTx && externalRef ? `${externalRef}#${rows.indexOf(d)}` : externalRef, needsReview: !perTx && details.length > 1 });
      }
    }
    return { iban, currency, namespace: `camt.053.001.${nsm[1]}`, entries, closingBalanceCents: clbd ? (txt(clbd.CdtDbtInd) === 'DBIT' ? -1 : 1) * amountToCents(txt(clbd.Amt)!) : null, closingBalanceDate: clbd ? txt(clbd.Dt?.Dt) : null };
  });
}

export function dedupeHash(e: ParsedEntry): string {
  const tail = e.externalRef ?? `${e.counterpartyIban ?? ''}|${e.descriptionRaw.toUpperCase().replace(/\s+/g, ' ').slice(0, 80)}`;
  return sha256Hex(`${e.iban}|${e.bookingDate}|${e.amountCents}|${tail}`);
}
```

- [ ] **Step 5: Run tests** → pass. **Commit**

```powershell
git add tests/fixtures/camt src/integrations/camt src/lib/hash.ts package.json package-lock.json
git commit -m "Phase 1: CAMT.053 parser with fixtures and dedupe hash"
```

---

### Task 2: Merchant normalisation

**Files:**
- Create: `src/normalise/merchant.ts`, `src/normalise/__tests__/merchant.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface MerchantInput { counterpartyIban: string | null; counterpartyName: string | null; descriptionRaw: string; ownIbans: string[] }
  export function merchantKey(i: MerchantInput): string;           // 'iban:NL…' | 'name:ALBERT HEIJN' | 'atm' | 'transfer:own'
  export function displayNameFrom(i: MerchantInput): string;       // 'Albert Heijn' (title case of the normalised name, aliases applied)
  export function stripPii(description: string): string;           // IBANs → 'IBAN', 'Naam: <x>' kept only when x is not a person-like two-word name; used for LLM samples
  ```

- [ ] **Step 1: Write the failing tests**

```ts
import { merchantKey, displayNameFrom, stripPii } from '../merchant';
const own = ['NL00ABNA0000001234', 'NL00ABNA0000005678'];
const mk = (descriptionRaw: string, extra: Partial<Parameters<typeof merchantKey>[0]> = {}) => merchantKey({ counterpartyIban: null, counterpartyName: null, descriptionRaw, ownIbans: own, ...extra });

test('BEA: text between Betaalpas and ,PAS; store number and city stripped', () => {
  expect(mk('BEA, Betaalpas   ALBERT HEIJN 1633 VEGHEL,PAS123   NR:8H2K3L, 12.09.26/14:31   VEGHEL')).toBe('name:ALBERT HEIJN');
  expect(mk('BEA, Betaalpas   LIDL 512 VEGHEL,PAS123   NR:1A2B3C, 12.09.26/12:01   VEGHEL')).toBe('name:LIDL');
});
test('Apple Pay prefix stripped', () => { expect(mk('BEA, Apple Pay   COFFEE COMPANY,PAS123   NR:X, 12.09.26/09:12   VEGHEL')).toBe('name:COFFEE COMPANY'); });
test('GEA → atm', () => { expect(mk('GEA, Betaalpas   GELDMAAT VEGHEL,PAS123   NR:X, 12.09.26/09:12')).toBe('atm'); });
test('SEPA incasso: Naam:', () => { expect(mk('SEPA Incasso algemeen doorlopend   Incassant: NL12ZZZ1   Naam: Ziggo Services BV   Machtiging: 1')).toBe('name:ZIGGO SERVICES BV'); });
test('counterparty IBAN wins over the description; own IBAN → transfer', () => {
  expect(mk('SEPA Overboeking   Naam: Woningstichting', { counterpartyIban: 'NL99BANK0000009876' })).toBe('iban:NL99BANK0000009876');
  expect(mk('SEPA Overboeking   Naam: M. Dwedar', { counterpartyIban: 'NL00ABNA0000005678' })).toBe('transfer:own');
});
test('display name: alias and title case', () => {
  expect(displayNameFrom({ counterpartyIban: null, counterpartyName: null, descriptionRaw: 'BEA, Betaalpas   AH TO GO 4412,PAS1   NR:X, 1.1.26/1:00', ownIbans: own })).toBe('Albert Heijn');
  expect(displayNameFrom({ counterpartyIban: null, counterpartyName: 'Ziggo Services BV', descriptionRaw: '', ownIbans: own })).toBe('Ziggo Services BV');
});
test('stripPii removes IBANs and person names', () => {
  expect(stripPii('SEPA Overboeking   IBAN: NL99BANK0000009876   Naam: J. de Vries   Omschrijving: Huur')).toBe('SEPA Overboeking IBAN: IBAN Naam: [naam] Omschrijving: Huur');
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

```ts
const CITIES = ['VEGHEL', 'AMSTERDAM', 'ROTTERDAM', 'DEN HAAG', 'UTRECHT', 'EINDHOVEN', 'TILBURG', 'GRONINGEN', 'BREDA', 'NIJMEGEN', 'DEN BOSCH', 'S-HERTOGENBOSCH', 'UDEN', 'OSS', 'HELMOND']; // ponytail: small list; extend from the owner's data when a city leaks into a key
const ALIASES: Record<string, string> = { 'AH': 'Albert Heijn', 'AH TO GO': 'Albert Heijn', 'ALBERT HEIJN': 'Albert Heijn', 'JUMBO': 'Jumbo', 'LIDL': 'Lidl', 'ALDI': 'Aldi', 'KRUIDVAT': 'Kruidvat', 'ETOS': 'Etos', 'HEMA': 'HEMA', 'NS': 'NS', 'THUISBEZORGD': 'Thuisbezorgd', 'BOL COM': 'bol.com', 'BOL.COM': 'bol.com' };

export interface MerchantInput { counterpartyIban: string | null; counterpartyName: string | null; descriptionRaw: string; ownIbans: string[] }

function rawName(i: MerchantInput): string | null {
  const d = i.descriptionRaw.replace(/\s+/g, ' ').trim();
  if (/^GEA,/i.test(d)) return 'atm';
  const bea = /^BEA, (?:Betaalpas|Apple Pay|Google Pay)\s+(.+?),PAS\d+/i.exec(d);
  if (bea) return bea[1];
  const naam = /Naam:\s*(.+?)(?:\s{2,}|\s+(?:Machtiging|Omschrijving|Kenmerk|IBAN|Incassant):|$)/i.exec(d);
  if (naam) return naam[1];
  return i.counterpartyName ?? null;
}
export function normaliseName(s: string): string {
  let n = s.toUpperCase().replace(/[^A-Z0-9&.\- ]/g, ' ').replace(/\s+/g, ' ').trim();
  n = n.split(' ').filter((tok) => !/^\d+$/.test(tok) && !/^\d{3,5}$/.test(tok)).join(' ');
  for (const c of CITIES) n = n.replace(new RegExp(`\\s${c}$`), '');
  return n.trim();
}
export function merchantKey(i: MerchantInput): string {
  if (i.counterpartyIban && i.ownIbans.includes(i.counterpartyIban)) return 'transfer:own';
  if (i.counterpartyIban) return `iban:${i.counterpartyIban}`;
  const r = rawName(i);
  if (r === 'atm') return 'atm';
  return r ? `name:${normaliseName(r)}` : `name:${normaliseName(i.descriptionRaw).slice(0, 40) || 'UNKNOWN'}`;
}
const title = (s: string) => s.toLowerCase().replace(/(^|\s|-)([a-z])/g, (_, p, c) => p + c.toUpperCase());
export function displayNameFrom(i: MerchantInput): string {
  if (i.counterpartyName) return i.counterpartyName.trim();
  const r = rawName(i);
  if (!r || r === 'atm') return r === 'atm' ? 'Geldautomaat' : title(normaliseName(i.descriptionRaw).slice(0, 40));
  const n = normaliseName(r);
  return ALIASES[n] ?? title(n);
}
export function stripPii(description: string): string {
  return description.replace(/\s+/g, ' ').replace(/\b[A-Z]{2}\d{2}[A-Z]{4}\d{10}\b/g, 'IBAN').replace(/Naam:\s*[A-Z]\.?\s?(?:de |van |der |den )?[A-Za-z-]+/g, 'Naam: [naam]').trim();
}
```
`transfer:own` rows get category `transfer` (or `savings` when the target is a goal's account, Phase 2) and never reach the LLM.

- [ ] **Step 4: Run** → pass. **Commit** `git commit -m "Phase 1: merchant key normalisation"`.

---

### Task 3: Seed taxonomy, seed rules, Phase 1 migration

**Files:**
- Create: `src/data/seed/taxonomy.json`, `src/data/seed/merchant-rules.json`, `src/data/seed/index.ts`, `src/data/seed/__tests__/seed.test.ts`, `src/data/migrations/0001_phase1.sql` (via drizzle-kit)
- Modify: `src/data/schema.ts`, `src/data/demo/fixture.ts` (categories now come from the taxonomy; keep the 13 demo ids stable), `app/_layout.tsx` (`DemoGate` also seeds taxonomy on the real db once)

**Interfaces:**
- Produces:
  ```ts
  // taxonomy.json: [{ id, key, name, kind, parentKey? }] — kinds income|fixed|variable|savings|transfer|ignore; keys are the prototype's --cat-* keys where they exist (boodschappen, uiteten, bezorgd, koffie, vervoer, kleding, overig, inkomen, openstaand, abonnementen, wonen, verzekeringen, sparen) plus the rest of §10.4 (energie, water, internet-tv, telefoon, zorgverzekering, sportschool, kinderopvang, lening, belastingen, ov, parkeren, verzorging, gezondheid, huishouden, elektronica, vermaak, hobby, cadeaus, vakantie, contant, vakantiegeld, dertiende-maand, toeslagen, terugbetaling, overboeking, correctie)
  // merchant-rules.json: [{ merchantKey: 'name:ALBERT HEIJN', displayName: 'Albert Heijn', categoryKey: 'boodschappen' }, …] (~80)
  export async function seedTaxonomyAndRules(db: Db): Promise<{ categories: number; rules: number }>; // idempotent: insert missing by key only
  // schema additions
  corrections (id PK, task TEXT, input TEXT, wrongOutput TEXT, rightOutput TEXT, createdAt TEXT)
  llmCalls (id PK, task TEXT, provider TEXT, model TEXT, promptVersion TEXT, inputTokens INT NULL, outputTokens INT NULL, ms INT, ok INT, error TEXT NULL, createdAt TEXT)
  transactions.promptVersion TEXT NULL · merchantRules.promptVersion TEXT NULL · merchantRules.categoryKey via categories.key (join)
  ```

- [ ] **Step 1: Write the failing test**

```ts
import taxonomy from '../taxonomy.json'; import rules from '../merchant-rules.json';
test('taxonomy keys are unique and cover the prototype category tokens', () => {
  const keys = taxonomy.map((c) => c.key);
  expect(new Set(keys).size).toBe(keys.length);
  for (const k of ['boodschappen', 'uiteten', 'bezorgd', 'koffie', 'vervoer', 'kleding', 'overig', 'inkomen', 'openstaand', 'abonnementen', 'wonen', 'verzekeringen', 'sparen']) expect(keys).toContain(k);
});
test('every seed rule points at an existing category and has ≥ 80 entries', () => {
  const keys = new Set(taxonomy.map((c) => c.key));
  expect(rules.length).toBeGreaterThanOrEqual(80);
  for (const r of rules) { expect(keys.has(r.categoryKey)).toBe(true); expect(r.merchantKey).toMatch(/^name:[A-Z0-9&.\- ]+$/); }
});
```

- [ ] **Step 2: Run** → FAIL (files missing).

- [ ] **Step 3: Write the JSON files**

`merchant-rules.json` from phone spec §10.4's list, keys produced by `normaliseName` of the merchant as it appears in ABN AMRO descriptions. First entries:
```json
[
  { "merchantKey": "name:ALBERT HEIJN", "displayName": "Albert Heijn", "categoryKey": "boodschappen" },
  { "merchantKey": "name:AH TO GO", "displayName": "Albert Heijn", "categoryKey": "boodschappen" },
  { "merchantKey": "name:JUMBO", "displayName": "Jumbo", "categoryKey": "boodschappen" },
  { "merchantKey": "name:LIDL", "displayName": "Lidl", "categoryKey": "boodschappen" },
  { "merchantKey": "name:ALDI", "displayName": "Aldi", "categoryKey": "boodschappen" },
  { "merchantKey": "name:PLUS", "displayName": "Plus", "categoryKey": "boodschappen" },
  { "merchantKey": "name:DIRK VD BROEK", "displayName": "Dirk", "categoryKey": "boodschappen" },
  { "merchantKey": "name:KRUIDVAT", "displayName": "Kruidvat", "categoryKey": "verzorging" },
  { "merchantKey": "name:ETOS", "displayName": "Etos", "categoryKey": "verzorging" },
  { "merchantKey": "name:ACTION", "displayName": "Action", "categoryKey": "huishouden" },
  { "merchantKey": "name:HEMA", "displayName": "HEMA", "categoryKey": "huishouden" },
  { "merchantKey": "name:NS GROEP", "displayName": "NS", "categoryKey": "ov" },
  { "merchantKey": "name:NS", "displayName": "NS", "categoryKey": "ov" },
  { "merchantKey": "name:SHELL", "displayName": "Shell", "categoryKey": "vervoer" },
  { "merchantKey": "name:TINQ", "displayName": "TinQ", "categoryKey": "vervoer" },
  { "merchantKey": "name:Q-PARK", "displayName": "Q-Park", "categoryKey": "parkeren" },
  { "merchantKey": "name:BOL.COM", "displayName": "bol.com", "categoryKey": "overig" },
  { "merchantKey": "name:ZALANDO", "displayName": "Zalando", "categoryKey": "kleding" },
  { "merchantKey": "name:THUISBEZORGD", "displayName": "Thuisbezorgd", "categoryKey": "bezorgd" },
  { "merchantKey": "name:UBER EATS", "displayName": "Uber Eats", "categoryKey": "bezorgd" },
  { "merchantKey": "name:NETFLIX", "displayName": "Netflix", "categoryKey": "abonnementen" },
  { "merchantKey": "name:SPOTIFY", "displayName": "Spotify", "categoryKey": "abonnementen" },
  { "merchantKey": "name:ZIGGO SERVICES BV", "displayName": "Ziggo", "categoryKey": "internet-tv" },
  { "merchantKey": "name:KPN", "displayName": "KPN", "categoryKey": "internet-tv" },
  { "merchantKey": "name:ODIDO", "displayName": "Odido", "categoryKey": "telefoon" },
  { "merchantKey": "name:ENECO", "displayName": "Eneco", "categoryKey": "energie" },
  { "merchantKey": "name:VATTENFALL", "displayName": "Vattenfall", "categoryKey": "energie" },
  { "merchantKey": "name:ESSENT", "displayName": "Essent", "categoryKey": "energie" },
  { "merchantKey": "name:BELASTINGDIENST", "displayName": "Belastingdienst", "categoryKey": "belastingen" },
  { "merchantKey": "name:KLARNA", "displayName": "Klarna", "categoryKey": "openstaand" },
  { "merchantKey": "name:RIVERTY", "displayName": "Riverty", "categoryKey": "openstaand" },
  { "merchantKey": "name:COFFEE COMPANY", "displayName": "Coffee Company", "categoryKey": "koffie" }
]
```
Continue to ≥ 80 with the rest of §10.4 (Coop, Spar, Vomar, Hoogvliet, Trekpleister, BP, Tango, Esso, Total, GVB, RET, HTM, OV-chipkaart, Greenchoice, Budget Energie, Brabant Water, Vitens, Evides, CZ, VGZ, Menzis, Zilveren Kruis, DSW, gemeente (name:GEMEENTE), waterschap, CJIB, DUO, AfterPay, in3, ICS, Basic-Fit, Disney, Amazon, Coolblue, MediaMarkt, IKEA, Praxis, Gamma, Ikea, Primark, H&M, Zara, Douglas, Rituals, Pathé, Starbucks, McDonald's, Domino's, Picnic, Flink, Gorillas, Tikkie (transfer, `overboeking`), PayPal (unknown → `overig` with `needsReview`? no: not a rule; leave PayPal out so the LLM handles it per §27.2)).

`src/data/seed/index.ts`:
```ts
import { eq } from 'drizzle-orm';
import * as schema from '../schema';
import type { Db } from '../db';
import taxonomy from './taxonomy.json'; import rules from './merchant-rules.json';
import { getClock } from '@/lib/clock';

export async function seedTaxonomyAndRules(db: Db) {
  const now = getClock()().toISOString();
  let categories = 0, rulesN = 0;
  await db.transaction(async (tx) => {
    const existing = new Set((await tx.select({ key: schema.categories.key }).from(schema.categories)).map((c) => c.key));
    for (const c of taxonomy) if (!existing.has(c.key)) { await tx.insert(schema.categories).values({ key: c.key, name: c.name, kind: c.kind as any, parentId: null }); categories++; }
    const byKey = new Map((await tx.select({ id: schema.categories.id, key: schema.categories.key }).from(schema.categories)).map((c) => [c.key, c.id]));
    const have = new Set((await tx.select({ k: schema.merchantRules.merchantKey }).from(schema.merchantRules)).map((r) => r.k));
    for (const r of rules) if (!have.has(r.merchantKey)) { await tx.insert(schema.merchantRules).values({ merchantKey: r.merchantKey, displayName: r.displayName, categoryId: byKey.get(r.categoryKey)!, confidence: 1, source: 'seed', createdAt: now, updatedAt: now }); rulesN++; }
  });
  return { categories, rules: rulesN };
}
```

- [ ] **Step 4: Schema additions and migration**

Add to `src/data/schema.ts`: `corrections`, `llmCalls` tables and `promptVersion: text('prompt_version')` on `transactions` and `merchantRules`. Run `npm run db:generate` → `0001_*.sql`. Call `seedTaxonomyAndRules(getDb())` once after migrations in `DemoGate` (rename it `DbGate`) for the real db; the demo db keeps the fixture's categories (the fixture's 13 ids must match the taxonomy's first 13 rows — reorder `taxonomy.json` so they do).

- [ ] **Step 5: Run tests, typecheck, drift, commit**

`npx jest src/data && npm run typecheck && npm run drift` → pass.
```powershell
git add src/data app/_layout.tsx
git commit -m "Phase 1: seed taxonomy, 80 merchant rules, corrections and llm_calls tables"
```

---

### Task 4: Import repository — idempotent insert and account upsert

**Files:**
- Create: `src/data/repos/import.ts`, `src/data/repos/__tests__/import.test.ts`
- Modify: `src/data/repos/transactions.ts` (add `listUncategorised`, `listNeedsReview`, `setCategory`)

**Interfaces:**
- Produces:
  ```ts
  export async function upsertAccount(db, a: { iban: string; provider: 'abnamro' | 'camt'; currency: string; balanceCents?: number | null; balanceAsOf?: string | null }): Promise<number>; // id; name defaults to `Rekening •••• ${last4}`
  export async function insertTransactions(db, rows: NewTransaction[]): Promise<{ inserted: number[]; ignored: number }>; // INSERT OR IGNORE on dedupe_hash; returns new ids
  export async function recordSyncRun(db, r: { source: 'camt' | 'bank' | 'lidl' | 'ah' | 'mail'; startedAt: string; finishedAt: string; ok: boolean; newCount: number; dupCount: number; error?: string }): Promise<void>;
  export async function listUncategorised(db, ids?: number[]): Promise<{ id: number; merchantKey: string; descriptionRaw: string; amountCents: number }[]>;
  export async function setCategory(db, txId: number, categoryId: number, source: 'manual' | 'rule' | 'llm' | 'commitment', promptVersion?: string): Promise<void>;
  ```

- [ ] **Step 1: Write the failing test** (Jest can't open expo-sqlite; test against `better-sqlite3` through `drizzle-orm/better-sqlite3` with the same schema — install `better-sqlite3` as a dev dependency and add `src/data/__tests__/testDb.ts` exporting `makeTestDb()` that runs the migrations folder's SQL files in order)

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { upsertAccount, insertTransactions } from '../import';
import { parseCamt, dedupeHash } from '@/integrations/camt/parser';
import fs from 'node:fs'; import path from 'node:path';

test('re-import inserts 0', async () => {
  const db = makeTestDb();
  const [st] = parseCamt(fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/camt/full-month.xml'), 'utf8'));
  const accountId = await upsertAccount(db, { iban: st.iban, provider: 'camt', currency: 'EUR' });
  const rows = st.entries.map((e) => ({ accountId, bookingDate: e.bookingDate, valueDate: e.valueDate, amountCents: e.amountCents, currency: e.currency, counterpartyName: e.counterpartyName, counterpartyIban: e.counterpartyIban, descriptionRaw: e.descriptionRaw, merchantKey: 'x', source: 'camt' as const, externalRef: e.externalRef, dedupeHash: dedupeHash(e), needsReview: e.needsReview ? 1 : 0, createdAt: '2026-09-13T00:00:00.000Z' }));
  const first = await insertTransactions(db, rows);
  const second = await insertTransactions(db, rows);
  expect(first.inserted.length).toBe(rows.length); expect(second.inserted).toEqual([]); expect(second.ignored).toBe(rows.length);
});
test('upsertAccount is idempotent on IBAN', async () => {
  const db = makeTestDb();
  const a = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  expect(await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR', balanceCents: 5 })).toBe(a);
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

```ts
import { eq, inArray, isNull, and } from 'drizzle-orm';
import * as schema from '../schema';
import type { Db } from '../db';
import { getClock } from '@/lib/clock';
type NewTransaction = typeof schema.transactions.$inferInsert;

export async function upsertAccount(db: Db, a: { iban: string; provider: string; currency: string; balanceCents?: number | null; balanceAsOf?: string | null }): Promise<number> {
  const [row] = await db.select({ id: schema.accounts.id }).from(schema.accounts).where(eq(schema.accounts.iban, a.iban));
  if (row) { if (a.balanceCents != null) await db.update(schema.accounts).set({ balanceCents: a.balanceCents, balanceAsOf: a.balanceAsOf ?? null }).where(eq(schema.accounts.id, row.id)); return row.id; }
  const [ins] = await db.insert(schema.accounts).values({ iban: a.iban, provider: a.provider, currency: a.currency, name: `Rekening •••• ${a.iban.slice(-4)}`, role: 'current', inBudget: 1, balanceCents: a.balanceCents ?? null, balanceAsOf: a.balanceAsOf ?? null, createdAt: getClock()().toISOString() }).returning({ id: schema.accounts.id });
  return ins.id;
}
export async function insertTransactions(db: Db, rows: NewTransaction[]): Promise<{ inserted: number[]; ignored: number }> {
  const inserted: number[] = [];
  await db.transaction(async (tx) => {
    for (const chunk of chunks(rows, 200)) {
      const res = await tx.insert(schema.transactions).values(chunk).onConflictDoNothing({ target: schema.transactions.dedupeHash }).returning({ id: schema.transactions.id });
      inserted.push(...res.map((r) => r.id));
    }
  });
  return { inserted, ignored: rows.length - inserted.length };
}
const chunks = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
```
(`accounts.balanceCents`/`balanceAsOf` are added to the schema in this task's migration if D1 did not already add them for the Today balance row; check `schema.ts` first.) `recordSyncRun` inserts into `sync_runs`; `listUncategorised` selects `category_id IS NULL AND merchant_key NOT LIKE 'transfer:%'`; `setCategory` updates `category_id, category_source, prompt_version`.

- [ ] **Step 4: Run, commit** `git commit -m "Phase 1: import repository with idempotent inserts"`.

---

### Task 5: Provider presets, secrets, task settings, the OpenAI-compatible adapter

**Files:**
- Create: `config/providers.json`, `src/integrations/llm/providers.ts`, `secrets.ts`, `settings.ts`, `openaiCompatible.ts`, `types.ts`, `src/integrations/llm/__tests__/adapter.test.ts`, `tests/fixtures/llm/categorise/response-ok.json`, `response-bad-then-ok.json`
- Install: `npx expo install expo-secure-store`

**Interfaces:**
- Produces:
  ```ts
  // types.ts
  export type LlmTask = 'categorise' | 'itemKinds' | 'receiptVision' | 'chat' | 'explain';
  export interface TaskConfig { providerId: string; baseUrl: string; model: string }
  export interface ChatMessage { role: 'system' | 'user' | 'assistant' | 'tool'; content: string | { type: 'text' | 'image_url'; text?: string; image_url?: { url: string } }[]; tool_call_id?: string; name?: string }
  export interface CompleteOptions<T> { json?: boolean; schema?: ZodType<T>; tools?: unknown[]; maxTokens?: number; promptVersion: string; fetchImpl?: typeof fetch }
  export interface CompleteResult<T> { data: T; raw: string; usage?: { input: number; output: number }; ms: number; retried: boolean }
  // providers.ts
  export interface Preset { id: string; displayName: string; baseUrl: string; keyHint: string; policyUrl: string; modelsEndpoint: boolean; recommended: { text: string[]; vision: string[] } }
  export function presets(): Preset[];
  export async function listModels(baseUrl: string, apiKey: string, fetchImpl?: typeof fetch): Promise<string[]>;   // GET {baseUrl}/models → data[].id; throws LlmError('auth' | 'network')
  export function pickRecommended(models: string[], patterns: string[]): string | null;
  // secrets.ts
  export async function getApiKey(providerId: string): Promise<string | null>;  // SecureStore key `llm.key.<providerId>`
  export async function setApiKey(providerId: string, key: string | null): Promise<void>;
  // settings.ts
  export async function getTaskConfig(db, task: LlmTask): Promise<TaskConfig | null>;   // settings key `ai.<task>` JSON; simple mode fills all text tasks from `ai.default`
  export async function setTaskConfig(db, task: LlmTask | 'default', c: TaskConfig): Promise<void>;
  // openaiCompatible.ts
  export class LlmError extends Error { code: 'not-configured' | 'auth' | 'network' | 'invalid-json' | 'schema' | 'rate-limit' | 'no-vision' }
  export async function complete<T = string>(db, task: LlmTask, messages: ChatMessage[], opts: CompleteOptions<T>): Promise<CompleteResult<T>>;
  ```

- [ ] **Step 1: `config/providers.json`** (phone spec §4.2a; model ids are patterns, not ids)

```json
[
  { "id": "deepseek", "displayName": "DeepSeek", "baseUrl": "https://api.deepseek.com/v1", "keyHint": "sk-…", "policyUrl": "https://platform.deepseek.com/privacy", "modelsEndpoint": true, "recommended": { "text": ["chat"], "vision": ["flash", "vl"] } },
  { "id": "gemini", "displayName": "Google Gemini", "baseUrl": "https://generativelanguage.googleapis.com/v1beta/openai", "keyHint": "AIza…", "policyUrl": "https://ai.google.dev/gemini-api/terms", "modelsEndpoint": true, "recommended": { "text": ["flash"], "vision": ["flash"] } },
  { "id": "openai", "displayName": "OpenAI (GPT)", "baseUrl": "https://api.openai.com/v1", "keyHint": "sk-…", "policyUrl": "https://openai.com/policies/privacy-policy", "modelsEndpoint": true, "recommended": { "text": ["mini"], "vision": ["mini"] } },
  { "id": "custom", "displayName": "Anders (OpenAI-compatible)", "baseUrl": "", "keyHint": "", "policyUrl": "", "modelsEndpoint": true, "recommended": { "text": [], "vision": [] } }
]
```
Verify each vendor's current OpenAI-compatible base URL against their docs at build time and note the check in `docs/DECISIONS.md`.

- [ ] **Step 2: Write the failing adapter tests** (fetch is injected; no network)

```ts
import { z } from 'zod';
import { complete, LlmError } from '../openaiCompatible';
import { makeTestDb } from '@/data/__tests__/testDb';
import { setTaskConfig } from '../settings';
jest.mock('../secrets', () => ({ getApiKey: async () => 'sk-test' }));
const okJson = (content: string) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }) });
const Schema = z.array(z.object({ merchant_key: z.string(), category: z.string(), confidence: z.number() }));

async function db() { const d = makeTestDb(); await setTaskConfig(d, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' }); return d; }

test('sends temperature 0 and json instruction, validates with zod', async () => {
  const calls: any[] = [];
  const fetchImpl = (async (url: string, init: any) => { calls.push({ url, body: JSON.parse(init.body) }); return okJson('[{"merchant_key":"name:X","category":"Groceries","confidence":0.9}]'); }) as any;
  const r = await complete(await db(), 'categorise', [{ role: 'user', content: 'hi' }], { json: true, schema: Schema, promptVersion: 'categorise@v1', fetchImpl });
  expect(calls[0].url).toBe('https://x/v1/chat/completions'); expect(calls[0].body.temperature).toBe(0); expect(calls[0].body.model).toBe('m');
  expect(r.data[0].category).toBe('Groceries'); expect(r.retried).toBe(false);
});
test('retries once with the validator error, then succeeds', async () => {
  let n = 0;
  const fetchImpl = (async (_u: string, init: any) => { n++; if (n === 1) return okJson('{"nope":1}'); expect(JSON.parse(init.body).messages.at(-1).content).toMatch(/failed/); return okJson('[{"merchant_key":"k","category":"Groceries","confidence":1}]'); }) as any;
  const r = await complete(await db(), 'categorise', [{ role: 'user', content: 'hi' }], { json: true, schema: Schema, promptVersion: 'v', fetchImpl });
  expect(r.retried).toBe(true); expect(n).toBe(2);
});
test('second failure → LlmError schema', async () => {
  const fetchImpl = (async () => okJson('garbage')) as any;
  await expect(complete(await db(), 'categorise', [{ role: 'user', content: 'hi' }], { json: true, schema: Schema, promptVersion: 'v', fetchImpl })).rejects.toMatchObject({ code: 'invalid-json' });
});
test('401 → auth; no config → not-configured', async () => {
  const fetchImpl = (async () => ({ ok: false, status: 401, text: async () => 'bad key' })) as any;
  await expect(complete(await db(), 'categorise', [], { promptVersion: 'v', fetchImpl })).rejects.toMatchObject({ code: 'auth' });
  await expect(complete(makeTestDb(), 'categorise', [], { promptVersion: 'v', fetchImpl })).rejects.toMatchObject({ code: 'not-configured' });
});
```

- [ ] **Step 3: Run** → FAIL.

- [ ] **Step 4: Implement `openaiCompatible.ts`**

```ts
import { getApiKey } from './secrets';
import { getTaskConfig } from './settings';
import type { Db } from '@/data/db';
import * as schema from '@/data/schema';
import { log } from '@/lib/log';
import { getClock } from '@/lib/clock';
import type { ChatMessage, CompleteOptions, CompleteResult, LlmTask } from './types';

export class LlmError extends Error { constructor(public code: 'not-configured' | 'auth' | 'network' | 'invalid-json' | 'schema' | 'rate-limit' | 'no-vision', detail?: string) { super(`${code}${detail ? ': ' + detail : ''}`); } }
const JSON_RULE = 'Return only JSON. No prose, no markdown fences.';

function extractJson(s: string): unknown {
  const m = /```(?:json)?\s*([\s\S]*?)```/.exec(s); const body = (m ? m[1] : s).trim();
  try { return JSON.parse(body); } catch { throw new LlmError('invalid-json', body.slice(0, 80)); }
}

export async function complete<T = string>(db: Db, task: LlmTask, messages: ChatMessage[], opts: CompleteOptions<T>): Promise<CompleteResult<T>> {
  const cfg = await getTaskConfig(db, task); if (!cfg) throw new LlmError('not-configured', task);
  const key = await getApiKey(cfg.providerId); if (!key && cfg.providerId !== 'custom') throw new LlmError('not-configured', 'key');
  const f = opts.fetchImpl ?? fetch;
  const t0 = Date.now();
  const call = async (msgs: ChatMessage[]) => {
    const body: any = { model: cfg.model, messages: msgs, temperature: 0, top_p: 1, max_tokens: opts.maxTokens ?? 2048 };
    if (opts.json) body.response_format = { type: 'json_object' };   // accepted by most providers; ignored otherwise (the instruction carries)
    if (opts.tools) body.tools = opts.tools;
    let res: Response;
    try { res = await f(`${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key ?? ''}` }, body: JSON.stringify(body) }); }
    catch (e) { throw new LlmError('network', String(e)); }
    if (res.status === 401 || res.status === 403) throw new LlmError('auth');
    if (res.status === 429) throw new LlmError('rate-limit');
    if (!res.ok) { const t = await res.text().catch(() => ''); throw new LlmError(/image|vision/i.test(t) ? 'no-vision' : 'network', `${res.status} ${t.slice(0, 120)}`); }
    const j: any = await res.json();
    return { content: String(j.choices?.[0]?.message?.content ?? ''), usage: j.usage ? { input: j.usage.prompt_tokens, output: j.usage.completion_tokens } : undefined, message: j.choices?.[0]?.message };
  };
  const record = async (ok: boolean, usage?: { input: number; output: number }, error?: string) =>
    db.insert(schema.llmCalls).values({ task, provider: cfg.providerId, model: cfg.model, promptVersion: opts.promptVersion, inputTokens: usage?.input ?? null, outputTokens: usage?.output ?? null, ms: Date.now() - t0, ok: ok ? 1 : 0, error: error ?? null, createdAt: getClock()().toISOString() }).catch(() => {});

  let msgs = opts.json ? [...messages.slice(0, -1), { ...messages.at(-1)!, content: `${messages.at(-1)!.content}\n${JSON_RULE}` }] : messages;
  let retried = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    let r; try { r = await call(msgs); } catch (e) { await record(false, undefined, String(e)); throw e; }
    if (!opts.json) { await record(true, r.usage); return { data: r.content as unknown as T, raw: r.content, usage: r.usage, ms: Date.now() - t0, retried }; }
    try {
      const parsed = extractJson(r.content);
      const data = opts.schema ? opts.schema.parse(parsed) : (parsed as T);
      await record(true, r.usage); return { data, raw: r.content, usage: r.usage, ms: Date.now() - t0, retried };
    } catch (e) {
      const err = e instanceof LlmError ? e : new LlmError('schema', (e as Error).message.slice(0, 200));
      log.warn('llm invalid output', { task, attempt, code: err.code });
      if (attempt === 1) { await record(false, r.usage, err.code); throw err; }
      retried = true;
      msgs = [...msgs, { role: 'assistant', content: r.content }, { role: 'user', content: `Your previous output failed: ${err.message}. Return corrected JSON only.` }];
    }
  }
  throw new LlmError('schema');
}
```
`providers.ts`, `secrets.ts` (expo-secure-store `getItemAsync`/`setItemAsync`/`deleteItemAsync`), `settings.ts` (JSON in `settings` table; simple mode: `ai.default` applies to every text task and `ai.receiptVision` separately) are straightforward; `listModels` calls `GET /models` with the bearer key and maps `data[].id`.

- [ ] **Step 5: Run tests, commit** `git commit -m "Phase 1: OpenAI-compatible LLM adapter, presets, secrets"`.

---

### Task 6: Categorisation task and the post-process pipeline

**Files:**
- Create: `src/integrations/llm/prompts/categorise.v1.ts`, `src/integrations/llm/tasks/categorise.ts`, `src/integrations/llm/__tests__/categorise.test.ts`, `tests/fixtures/llm/categorise/merchants.json`, `src/data/repos/rules.ts`, `src/app/sync/postProcess.ts`, `src/app/sync/__tests__/postProcess.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // prompts/categorise.v1.ts
  export const PROMPT_VERSION = 'categorise@v1';
  export function buildCategoriseMessages(i: { categories: { name: string; key: string; definition: string }[]; merchants: { merchant_key: string; samples: string[]; typical_amount_cents: number; count: number }[]; examples: CategoriseRow[] }): ChatMessage[]; // system text verbatim from build spec §27.2, USER block with CATEGORIES/MERCHANTS/EXAMPLES/SCHEMA
  export const CategoriseSchema: ZodType<CategoriseRow[]>; // { merchant_key, display_name (≤40), category (must be a taxonomy name or 'unknown'), subcategory: null, confidence 0..1 }
  // tasks/categorise.ts
  export async function categoriseMerchants(db, merchantKeys: string[], opts?: { fetchImpl?: typeof fetch }): Promise<{ rulesCreated: number; needsReview: number; skipped: 'not-configured' | 'network' | null }>;
  // repos/rules.ts
  export async function getRules(db, keys: string[]): Promise<Map<string, { categoryId: number; displayName: string; source: string }>>;
  export async function upsertRule(db, r: { merchantKey: string; displayName: string; categoryId: number; confidence: number; source: 'seed' | 'llm' | 'manual'; promptVersion?: string }): Promise<void>; // manual never overwritten by llm/seed
  export async function applyRuleToRows(db, merchantKey: string, categoryId: number, opts: { overwriteManual: false }): Promise<number>; // updates rows whose category_source is null/rule/llm
  export async function recordCorrection(db, c: { task: string; input: string; wrongOutput: string; rightOutput: string }): Promise<void>;
  // app/sync/postProcess.ts
  export async function postProcessNew(db, ids: number[], opts?: { fetchImpl?: typeof fetch }): Promise<{ ruled: number; llm: number; review: number; skippedLlm: string | null }>;
  ```

- [ ] **Step 1: Write the failing tests**

`tests/fixtures/llm/categorise/merchants.json`: 20 entries `{ merchant_key, samples: [stripped Dutch descriptions], typical_amount_cents, count, expected: { category, display_name } }` (Bakkerij Van Dijk → Coffee/Snacks, Q-Park → Parking, Etos → Personal care, Picnic → Groceries, Tikkie → Internal transfer, PayPal → unknown, …).

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { postProcessNew } from '../postProcess';
import { setTaskConfig } from '@/integrations/llm/settings';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => 'sk' }));

const row = (desc: string, cents: number, hash: string, accountId: number) => ({ accountId, bookingDate: '2026-09-12', amountCents: cents, currency: 'EUR', descriptionRaw: desc, merchantKey: '', source: 'camt' as const, dedupeHash: hash, needsReview: 0, createdAt: 't' });

test('seed rule hit → category without LLM; unknown → LLM → rule cached; low confidence → needs_review', async () => {
  const db = makeTestDb(); await seedTaxonomyAndRules(db);
  await setTaskConfig(db, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [row('BEA, Betaalpas   ALBERT HEIJN 1633,PAS1   NR:X, 12.09.26/14:31', -6742, 'h1', acc), row('BEA, Betaalpas   BAKKERIJ VAN DIJK,PAS1   NR:X, 12.09.26/08:00', -420, 'h2', acc), row('SEPA Overboeking   Naam: J. Jansen', -2500, 'h3', acc)]);
  const bodies: any[] = [];
  const fetchImpl = (async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify([{ merchant_key: 'name:BAKKERIJ VAN DIJK', display_name: 'Bakkerij Van Dijk', category: 'Coffee/Snacks', subcategory: null, confidence: 0.92 }, { merchant_key: 'name:J. JANSEN', display_name: 'J. Jansen', category: 'Other', subcategory: null, confidence: 0.5 }]) } }] }) }; }) as any;
  const r = await postProcessNew(db, inserted, { fetchImpl });
  expect(r).toMatchObject({ ruled: 1, llm: 2, review: 1 });
  const sent = JSON.stringify(bodies[0].messages);
  expect(sent).not.toMatch(/NL00ABNA/); expect(sent).toContain('name:BAKKERIJ VAN DIJK');
  // second run: the bakery is now a rule, no LLM call
  const { inserted: more } = await insertTransactions(db, [row('BEA, Betaalpas   BAKKERIJ VAN DIJK,PAS1   NR:Y, 13.09.26/08:00', -420, 'h4', acc)]);
  const r2 = await postProcessNew(db, more, { fetchImpl });
  expect(r2).toMatchObject({ ruled: 1, llm: 0 }); expect(bodies).toHaveLength(1);
});
test('LLM unreachable → rows stay uncategorised and skippedLlm is set', async () => {
  const db = makeTestDb(); await seedTaxonomyAndRules(db);
  await setTaskConfig(db, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [row('BEA, Betaalpas   ONBEKEND,PAS1   NR:X, 12.09.26/14:31', -100, 'h9', acc)]);
  const r = await postProcessNew(db, inserted, { fetchImpl: (async () => { throw new Error('offline'); }) as any });
  expect(r.skippedLlm).toBe('network'); expect(r.llm).toBe(0);
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

`postProcessNew`: (1) load own IBANs from `accounts`; for each id compute `merchantKey`/`displayName` via `src/normalise/merchant.ts` and write them; `transfer:own` → category `overboeking` source `rule`; (2) `getRules` for the distinct keys → `setCategory(..., 'rule')`; (3) remaining distinct keys (excluding `atm` → category `contant` by rule) in batches of ≤ 50 → `categoriseMerchants`; (4) return counts. `categoriseMerchants`: builds samples with `stripPii(descriptionRaw).slice(0, 120)` (≤ 2 per key), typical amount (median of abs cents), count; calls `complete(db, 'categorise', buildCategoriseMessages(...), { json: true, schema: CategoriseSchema, promptVersion: PROMPT_VERSION, maxTokens: 60 * keys.length + 200 })`; validates that every returned `merchant_key` is one of the inputs and `category` is a taxonomy name or `unknown`; applies the §27.2 post-rule (samples contain `SEPA Incasso` and category kind is `variable` → confidence − 0.2); for each row: `unknown` or confidence < 0.7 → `needs_review = 1` and no rule; else `upsertRule(source 'llm', promptVersion)` + `setCategory(..., 'llm')`; 0.7–0.85 → also `needs_review = 1` (shows the "?" chip once, cleared when the owner opens the detail — D1's detail screen calls `clearReview(id)` on mount; add that repo function). `LlmError` codes `not-configured`/`network`/`auth`/`rate-limit` → return `skippedLlm` and leave rows for the next run (never throw out of `postProcessNew`). The EXAMPLES block: 12 rows hard-coded in `categorise.v1.ts` from Dutch merchants (the golden set of build spec §27.6 replaces them in Phase 8's refresh job).

`buildCategoriseMessages` system text: copy build spec §27.2 SYSTEM verbatim; USER: `CATEGORIES: <json>\nMERCHANTS: <json>\nEXAMPLES: <json>\nSCHEMA: [{"merchant_key":string,"display_name":string,"category":string,"subcategory":string|null,"confidence":number}]`.

- [ ] **Step 4: Run tests, commit** `git commit -m "Phase 1: LLM categorisation with rule caching and post-process pipeline"`.

---

### Task 7: Category editing re-applies as a rule; corrections captured

**Files:**
- Modify: `src/components/sheets/CategoryPicker.tsx` (D1), `src/hooks/useTransaction.ts`, `src/data/repos/rules.ts`
- Create: `src/hooks/useSetCategory.ts`, `src/hooks/__tests__/setCategory.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export async function changeCategory(db, i: { txId: number; categoryId: number; applyToEarlier: boolean }): Promise<{ applied: number }>;
  // writes transactions.category (source 'manual'); upserts the merchant rule as 'manual' (never overwritten later); when applyToEarlier, applyRuleToRows() for rule/llm rows of that key; records a correction row when the previous source was 'llm'
  export function useSetCategory(): UseMutationResult<{ applied: number }, Error, { txId: number; categoryId: number; applyToEarlier: boolean }>; // invalidates ['transaction', id], ['transactions'], ['today']
  ```

- [ ] **Step 1: Write the failing test**

```ts
test('manual change becomes a manual rule, re-applies to llm rows, records a correction', async () => {
  const db = makeTestDb(); await seedTaxonomyAndRules(db);
  // insert two rows with merchant_key 'name:X', category via llm = boodschappen
  // changeCategory(row1 → koffie, applyToEarlier: true)
  // expect both rows category koffie; rule source 'manual'; corrections has 1 row with task 'categorise'
  // a later upsertRule(source 'llm') for 'name:X' must not change the rule
});
```
Fill in with the repo functions from Tasks 4–6.

- [ ] **Step 2: Implement `changeCategory`** in `src/data/repos/rules.ts`, the mutation hook, and wire `CategoryPicker`'s save button: in demo mode keep the toast-only behaviour (`session.demo`), otherwise `mutate` then toast composer `categorySaved(label, applied)` (the same composer D1 used with the demo count).

- [ ] **Step 3: Run tests, visual test for `tx-detail`, commit** `git commit -m "Phase 1: category edits become manual rules"`.

---

### Task 8: Settings → Import — real flow

**Files:**
- Create: `src/app/import/importCamt.ts`, `src/hooks/useImport.ts`
- Modify: `src/screens/SettingsImport.tsx` (D3), `src/hooks/useToday.ts` (setup banners driven by real state)
- Install: `npx expo install expo-document-picker`

**Interfaces:**
- Produces:
  ```ts
  export type ImportProgress = { stage: 'reading' } | { stage: 'categorising'; newCount: number; dupCount: number; accounts: number } | { stage: 'done'; newCount: number; dupCount: number; accounts: number; fixedFound: number; skippedLlm: string | null } | { stage: 'error'; code: 'not-camt053' | 'malformed' | 'read' };
  export async function importCamtFiles(db, uris: string[], onProgress: (p: ImportProgress) => void): Promise<void>;
  export function useImport(): { progress: ImportProgress | null; pick(): Promise<void> };   // pick = expo-document-picker (multiple, type 'text/xml' + '*/*'), then importCamtFiles
  ```
- `fixedFound` is 0 until Phase 2 adds recurring detection (the prototype shows "14 vaste lasten gevonden"; the line renders `t('categorieen-toegewezen')` alone when 0 — confirm the id via `design/strings.json`).

- [ ] **Step 1: Implement `importCamtFiles`**

For each uri: `FileSystem.readAsStringAsync` → `parseCamt` (catch `CamtError` → `error`) → per statement `upsertAccount` (with closing balance) → rows → `insertTransactions` → collect ids; `onProgress({ stage: 'categorising', … })`; `postProcessNew(db, allIds)`; `recordSyncRun(source 'camt')`; `onProgress({ stage: 'done', … })`; `queryClient.invalidateQueries()` for all keys. Runs in one `try/catch`; errors log with `log.error` and report `error`.

- [ ] **Step 2: Wire the screen**

`SettingsImport` renders by `progress.stage` exactly the three states the prototype shows (`7-js.html` lines 215–219): spinner + `t('bestand-lezen')`; body line composer `importCounts(newCount, dupCount, accounts)` (`1.842 nieuw, 0 dubbel, 2 rekeningen` — Stage 0's audit added this pattern) + spinner `t('categorieen-toewijzen')`; done → counts + fine-coloured `t('categorieen-toegewezen')` [+ composer `fixedCostsFound(n)` when > 0] + primary `t('naar-vandaag')` → `/`. Errors: `t('kon-het-bestand-niet-lezen')`-style id — if no such string exists, add it through the prototype (design-change path, AGENTS.md §5) before wiring; do not invent text in code.

- [ ] **Step 3: Today first-run state on real data**

`buildToday` (D1) already computes `setup` from "no transactions"; make the four banners react to real state: import banner hidden once `transactions` has rows; payday banner until `settings.payday`; confirm banner until Phase 2 (hidden when 0 candidates); bank banner until Phase 5 (kept, `Later` sets `settings.bankBannerDismissed`).

- [ ] **Step 4: Device test**

On the phone (real db, `EXPO_PUBLIC_DEMO` unset): import the owner's 18 months of CAMT files → counts shown; import the same files again → `0 nieuw`; Transactions shows real rows with categories; ≥ 90 % have a category without `?`. Record the numbers in `docs/DECISIONS.md`.

- [ ] **Step 5: Commit** `git commit -m "Phase 1: CAMT import flow in Settings"`.

---

### Task 9: Settings → AI — provider picker, key entry, models, test sheet, eval script

**Files:**
- Create: `src/hooks/useAiSettings.ts`, `src/integrations/llm/eval.ts`, `tools/llm-eval.ts`
- Modify: `src/screens/SettingsAI.tsx`, `src/components/sheets/ProviderPicker.tsx`, `src/components/sheets/AiTest.tsx` (all D3)

**Interfaces:**
- Produces:
  ```ts
  export interface EvalResult { task: 'categorise'; total: number; correct: number; avgMs: number; wrong: { name: string; got: string; expected: string }[]; costPer100: number | null }
  export async function runEval(db, task: 'categorise', opts?: { fetchImpl?: typeof fetch }): Promise<EvalResult>; // runs tests/fixtures/llm/categorise/merchants.json through categoriseMerchants' prompt without writing rules
  export function useAiSettings(): { presets: Preset[]; tasks: Record<LlmTask, TaskConfig | null>; keyState(providerId): 'set' | 'missing'; saveProvider(i: { task: LlmTask | 'default'; providerId; baseUrl; model; apiKey?: string }): Promise<{ models: string[] } | { error: LlmError['code'] }>; test(task): Promise<EvalResult> }
  ```

- [ ] **Step 1: `runEval`** — pure function over the fixture: build messages with the fixture merchants, call `complete`, compare `category` to `expected.category`; `costPer100` from `usage` × a per-provider price table in `providers.json` (`pricePerMTokens: { input, output } | null`; null → `—`).

- [ ] **Step 2: `tools/llm-eval.ts`** (node, `npx tsx tools/llm-eval.ts --task categorise --provider deepseek --key $KEY --model deepseek-chat`): imports `buildCategoriseMessages` + the fixture, calls the provider with plain `fetch`, prints `47/50 correct · 1.8 s avg` and the wrong rows. Shares the comparison code with `runEval` (export `scoreCategorise(rows, fixture)` from `eval.ts`).

- [ ] **Step 3: Wire the screens**

`ProviderPicker` (`5b-extra-sheets.html` 135–146): `Segmented` over presets (`DeepSeek`, `Google Gemini`, `OpenAI`, `Anders`), model field (pre-filled by `pickRecommended(models, recommended.text)` after the key validates), key field (`secureTextEntry`, masked `sk-••••4f2a` display when set), `Opslaan` → `saveProvider` (`listModels` validates the key; `auth` → inline `t('sleutel-niet-geldig')`-style id from the prototype dictionary or add it via the prototype), `Test` → opens `AiTest`. `SettingsAI`: per-task rows show `provider · model` from `tasks`; the privacy paragraph and policy link from the preset; `Test` button → `AiTest`. `AiTest` shows a spinner while `runEval` runs, then `94 %` + `goed` chip (≥ 90 fine, ≥ 75 tight, else over), composer `evalSummary(correct, total, avgS, costPer100)`, and the wrong rows as `got → verwacht expected`. Demo mode returns the fixture result the prototype shows.

- [ ] **Step 4: Device test** — paste a real DeepSeek (or Gemini) key, `Test` → accuracy shown; then re-run the import categorisation for still-uncategorised rows from Diagnostics (`Categoriseer opnieuw` button: if the prototype has no such button, run `postProcessNew` for uncategorised rows automatically after a successful key save).

- [ ] **Step 5: Commit** `git commit -m "Phase 1: AI provider settings, key validation and eval"`.

---

### Task 10: Encrypted backup export and restore

**Files:**
- Create: `src/app/backup/crypto.ts`, `src/app/backup/BackupService.ts`, `src/app/backup/__tests__/crypto.test.ts`, `src/hooks/useBackup.ts`
- Modify: `src/screens/SettingsBackup.tsx`, `src/components/Dialog` registration for `restore` (D3)

**Interfaces:**
- Produces:
  ```ts
  // crypto.ts (pure; @noble)
  export function deriveKey(passphrase: string, salt: Uint8Array): Uint8Array;          // scrypt N=2^15 r=8 p=1 → 32 bytes
  export function encrypt(plain: Uint8Array, passphrase: string): Uint8Array;            // 'KMP1' | salt(16) | nonce(12) | aes-256-gcm ciphertext+tag
  export function decrypt(blob: Uint8Array, passphrase: string): Uint8Array;             // throws BackupError('wrong-passphrase' | 'corrupt')
  // BackupService.ts
  export async function exportBackup(db, opts: { includeImages: boolean }): Promise<{ uri: string; bytes: number; name: string }>; // kompas-backup-yyyyMMdd-HHmm.enc in the SAF folder from settings.backup.folderUri; keeps the last 14
  export async function restoreBackup(db, fileUri: string, passphrase: string): Promise<void>;  // replaces kompas.db (+images) after decrypt; app reloads
  export async function listBackups(): Promise<{ name: string; bytes: number; modifiedAt: string }[]>;
  export async function pickFolder(): Promise<string | null>;   // FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync
  export async function setPassphrase(p: string, remember: boolean): Promise<void>; // SecureStore 'backup.passphrase' when remember; settings.backup.passphraseSet = true
  ```
- Archive format (ponytail: no tar/zip dependency): a JSON manifest `{ version: 1, createdAt, files: [{ path, bytes }] }` followed by the concatenated file bytes; `db` is the SQLite file read after `PRAGMA wal_checkpoint(TRUNCATE)`, `settings` is included as rows (not secrets), `receipts/*.jpg` when `includeImages`. The manifest length is a 4-byte LE prefix.

- [ ] **Step 1: Write the failing crypto test**

```ts
import { encrypt, decrypt } from '../crypto';
const bytes = new TextEncoder().encode('hello kompas');
test('round trip', () => { expect(new TextDecoder().decode(decrypt(encrypt(bytes, 'pw'), 'pw'))).toBe('hello kompas'); });
test('wrong passphrase', () => { expect(() => decrypt(encrypt(bytes, 'pw'), 'nope')).toThrow('wrong-passphrase'); });
test('tampered → corrupt', () => { const b = encrypt(bytes, 'pw'); b[b.length - 1] ^= 1; expect(() => decrypt(b, 'pw')).toThrow(/wrong-passphrase|corrupt/); });
test('magic header', () => { expect(new TextDecoder().decode(encrypt(bytes, 'pw').slice(0, 4))).toBe('KMP1'); });
```

- [ ] **Step 2: Implement `crypto.ts`**

```ts
import { gcm } from '@noble/ciphers/aes';
import { scrypt } from '@noble/hashes/scrypt';
import { randomBytes } from '@noble/hashes/utils';
export class BackupError extends Error { constructor(public code: 'wrong-passphrase' | 'corrupt' | 'no-folder' | 'no-passphrase') { super(code); } }
const MAGIC = new TextEncoder().encode('KMP1');
export const deriveKey = (p: string, salt: Uint8Array) => scrypt(new TextEncoder().encode(p.normalize('NFKC')), salt, { N: 2 ** 15, r: 8, p: 1, dkLen: 32 });
export function encrypt(plain: Uint8Array, passphrase: string): Uint8Array {
  const salt = randomBytes(16), nonce = randomBytes(12);
  const ct = gcm(deriveKey(passphrase, salt), nonce).encrypt(plain);
  const out = new Uint8Array(4 + 16 + 12 + ct.length); out.set(MAGIC, 0); out.set(salt, 4); out.set(nonce, 20); out.set(ct, 32); return out;
}
export function decrypt(blob: Uint8Array, passphrase: string): Uint8Array {
  if (blob.length < 32 || new TextDecoder().decode(blob.slice(0, 4)) !== 'KMP1') throw new BackupError('corrupt');
  try { return gcm(deriveKey(passphrase, blob.slice(4, 20)), blob.slice(20, 32)).decrypt(blob.slice(32)); } catch { throw new BackupError('wrong-passphrase'); }
}
// ponytail: scrypt in pure JS takes ~1–2 s on a phone; acceptable for a manual action. Switch to react-native-quick-crypto if it ever matters.
```

- [ ] **Step 3: `BackupService`** — `exportBackup`: checkpoint via `db.run(sql\`PRAGMA wal_checkpoint(TRUNCATE)\`)`, read `${SQLite.defaultDatabaseDirectory}/kompas.db` as base64 → bytes, build the archive, `encrypt`, write with `StorageAccessFramework.createFileAsync(folderUri, name, 'application/octet-stream')` + `writeAsStringAsync(base64)`, prune to 14 by name order, `settings.backup.lastAt/lastBytes`. `restoreBackup`: read → `decrypt` → parse manifest → close the db (`openDb` map delete + `closeAsync`) → write files → `Updates.reloadAsync()` (install `expo-updates`) or, in dev, `DevSettings.reload()`. Secrets are not restored: the owner re-enters keys (the AI screen shows `missing`).

- [ ] **Step 4: Wire `SettingsBackup`** — rows: folder (name from the SAF uri's last segment) → `pickFolder`; passphrase → a small sheet with two secure fields + `remember` switch (use `Sheet` + `AmountInput`-like fields; if the prototype has no passphrase sheet, ask the owner and build the minimal one, noting it under AGENTS.md §6); `Bonnen meenemen` switch → `settings.backup.includeImages`; `Nu back-uppen` → `exportBackup` → toast composer `backupMade(mb)`; `Laatste back-ups` from `listBackups`; `Herstellen` → document picker → dialog `restore` (`t('back-up-herstellen')`, body composer with the backup's date) → passphrase → `restoreBackup`. Today's first-run banner 6 (UI spec §5.1 "Stel een back-up in") shows until folder + passphrase are set; turns `tight` after 7 days.

- [ ] **Step 5: Device test** — back up on the phone, uninstall, reinstall, restore: transactions and rules present, AI key missing. **Commit** `git commit -m "Phase 1: encrypted backup export and restore"`.

---

### Task 11: Rolling log file, Diagnostics and Log viewer on real data

**Files:**
- Create: `src/lib/logFile.ts`, `src/hooks/useDiagnostics.ts`
- Modify: `src/lib/log.ts` (add a sink), `src/screens/SettingsDiagnostics.tsx`, `src/screens/SettingsLog.tsx` (D3)

- [ ] **Step 1: `logFile.ts`** — appends lines to `${documentDirectory}logs/kompas.log`; when > 512 KB, renames to `kompas.1.log` (keep 3). `log.ts` gains `addSink(fn)`; `AppProviders` registers the file sink on native only. `exportLog()` shares the current file via `expo-sharing` (install).

- [ ] **Step 2: Diagnostics** — `Synchronisaties` list from `sync_runs` (last 10; `camt` rows render as `Import` with composer `syncResult(time, newCount, dupCount)`; errors `over` chip `t('fout')`), the LLM call counter this month from `llm_calls` (`count` and summed tokens) as a meta line under the title, `Bekijk logboek` → `/settings/diagnostics/log` reads the file (`LogViewer` from D3), `Exporteer logboek` → share → toast `t('logboek-geexporteerd')`. Demo mode keeps the fixture rows.

- [ ] **Step 3: Commit** `git commit -m "Phase 1: rolling log file and diagnostics on real data"`.

---

### Task 12: Phase exit

- [ ] **Step 1: Suites** — `npm test`, `npm run typecheck`, `npm run drift`, `npm run visual` (all 61 still green).
- [ ] **Step 2: Acceptance on the owner's phone**, recorded in `docs/DECISIONS.md` with dates and numbers:
  - 18 months of CAMT imported; the import screen shows the counts.
  - Re-import of the same files inserts 0.
  - ≥ 90 % of transactions categorised without `?` (count `needs_review = 0 AND category_id IS NOT NULL` over all rows).
  - Changing a category on one Albert Heijn transaction with "Ook toepassen" updates every earlier `rule`/`llm` row of that key and leaves `manual` rows alone.
  - An encrypted backup written to the chosen folder restores on a wiped install (after uninstall/reinstall), with the AI key reported missing.
- [ ] **Step 3: PR** "Phase 1: CAMT import, categorisation, manual backup" with the numbers above, the eval accuracy, and any strings added through the prototype.
