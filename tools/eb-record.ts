// Re-records tests/fixtures/enablebanking/*.json from the owner's own Enable Banking application, scrubbed.
// Usage (never commit the key or a .env):
//   EB_APP_ID=<application id> EB_KEY=/path/to/private.pem npx tsx tools/eb-record.ts aspsps
//   … npx tsx tools/eb-record.ts auth            → prints the consent URL; open it, copy `code` from the redirect
//   … EB_CODE=<code> npx tsx tools/eb-record.ts session   → records sessions, two transaction pages, balances
// The scrub maps every IBAN to the demo's, names to "Merchant N" and keeps amounts only as the demo rows'.
import fs from 'node:fs';
import { mintJwt } from '../src/integrations/bank/jwt';
import { makeEbClient } from '../src/integrations/bank/enableBanking';

const OUT = 'tests/fixtures/enablebanking';
const appId = process.env.EB_APP_ID;
const pem = process.env.EB_KEY && fs.readFileSync(process.env.EB_KEY, 'utf8');
if (!appId || !pem) throw new Error('set EB_APP_ID and EB_KEY');
const eb = makeEbClient({ fetch, token: async () => mintJwt(appId, pem, new Date()) });

const ibans = new Map<string, string>();
const names = new Map<string, string>();
function scrub(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'name' && typeof x === 'string' ? (names.get(x) ?? names.set(x, `Merchant ${names.size + 1}`).get(x)) : scrub(x)]));
  if (typeof v === 'string') return v.replace(/\b[A-Z]{2}\d{2}[A-Z]{4}\d{10}\b/g, (m) => ibans.get(m) ?? ibans.set(m, `NL00ABNA${String(1234 + ibans.size * 4444).padStart(10, '0')}`).get(m)!);
  return v;
}
const save = (name: string, body: unknown) => fs.writeFileSync(`${OUT}/${name}.json`, JSON.stringify({ _source: 'recorded', ...(scrub(body) as object) }, null, 1) + '\n');

async function main() {
  const step = process.argv[2];
  if (step === 'aspsps') {
    save('application', await eb.application());
    save('aspsps', { aspsps: await eb.aspsps('NL', 'personal') });
  } else if (step === 'auth') {
    const until = new Date(Date.now() + 90 * 86_400_000).toISOString();
    const a = await eb.auth({ aspsp: { name: 'ABN AMRO', country: 'NL' }, redirectUrl: 'https://mohamedrdwedar.github.io/kompas-bank/callback/', validUntil: until, state: 'record' });
    save('auth', a);
    console.log(a.url);
  } else if (step === 'session') {
    const s = await eb.session(process.env.EB_CODE ?? '');
    save('sessions', s);
    const uid = s.accounts[0].uid;
    const from = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const p1 = await eb.transactions(uid, from);
    save('accounts-transactions-p1', p1);
    if (p1.continuation_key) save('accounts-transactions-p2', await eb.transactions(uid, from, p1.continuation_key));
    save('balances', { balances: await eb.balances(uid) });
  } else throw new Error('step: aspsps | auth | session');
}
main().catch((e) => { console.error(String(e)); process.exit(1); });
