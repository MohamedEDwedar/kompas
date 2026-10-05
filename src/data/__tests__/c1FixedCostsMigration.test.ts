import { applyMigration, dbAt } from './migrateTo';

const ID = 38;
function seed() {
  const { raw } = dbAt(ID - 1);
  const x = (s: string) => raw.exec(s);
  x(`insert into accounts (id, provider, name, currency, role, in_budget, created_at) values (1, 'camt', 'x', 'EUR', 'current', 1, 'now')`);
  x(`insert into categories (id, key, name, kind) values (1, 'energie', 'Energie', 'fixed'), (2, 'overig', 'Overig', 'variable'), (3, 'abonnementen', 'Abonnementen', 'fixed'), (4, 'zorgverzekering', 'Zorgverzekering', 'fixed')`);
  x(`insert into commitments (id, label, amount_cents, cadence, due_day, category_id, confirmed, active, provider) values (1, 'Energie · Eneco', 14500, 'monthly', 1, 1, 1, 1, null), (2, 'Zorgverzekering', 14200, 'monthly', 28, 4, 1, 1, 'CZ')`);
  x(`insert into transactions (id, account_id, booking_date, amount_cents, description_raw, merchant_key, display_name, category_id, source, dedupe_hash, created_at) values
    (1, 1, '2026-08-15', -2700, 'd', 'name:ODIDO', 'Odido', 3, 'camt', 'h1', 'now'), (2, 1, '2026-09-15', -2750, 'd', 'name:ODIDO', 'Odido', 3, 'camt', 'h2', 'now')`);
  x(`insert into contracts (id, label, kind, provider, commitment_id, start_date, end_date, notice_days, notes, active) values
    (1, 'Energie · Eneco', 'energie', 'Eneco', 1, '2025-03-01', '2027-03-01', 30, 'Fixed rate', 1),
    (2, 'Energie · Oud', 'energie', 'Oud', 1, null, null, 30, null, 1),
    (3, 'Mobiel · Odido', 'telefoon', 'Odido', null, null, '2027-01-15', 30, null, 1),
    (4, 'Mobiel · Lebara', 'telefoon', 'Lebara', null, null, null, 30, null, 1),
    (5, 'Gone', 'anders', 'Gone', null, null, null, 30, null, 0),
    (6, 'Zorg · CZ', 'zorg', 'CZ', 2, null, null, 30, null, 1)`);
  x(`insert into alerts (kind, dedupe_key, payload_json, severity, created_at, scheduled_for) values
    ('contract_expiring', 'contract_expiring:1:2027-01-16', '{"route":"/plan/contracts","label":"Energie · Eneco"}', 'warn', 'now', '2027-01-16T09:00:00'),
    ('contract_expiring', 'contract_expiring:3:2026-12-30', '{"route":"/plan/contracts"}', 'warn', 'now', '2026-12-30T09:00:00')`);
  x(`insert into settings (key, value, updated_at) values ('contracts.notContract.name:UNIVE', 'true', 'now'), ('payday', '24', 'now')`);
  return raw;
}
const q = (raw: ReturnType<typeof seed>, s: string) => raw.prepare(s).all() as Record<string, any>[];

test('0038 lends a linked contract\'s facts to its fixed cost and turns the rest into fixed costs', () => {
  const raw = seed();
  applyMigration(raw, ID);
  const c = Object.fromEntries(q(raw, `select * from commitments`).map((r) => [r.id, r]));
  // 1: the lowest contract id of the two pointing at it wins
  expect(c[1]).toMatchObject({ type: 'energy', provider: 'Eneco', start_date: '2025-03-01', end_date: '2027-03-01', notice_days: 30, notes: 'Fixed rate', amount_cents: 14500, amount_unknown: 0 });
  // 2: health insurance keeps its own provider, gets the type, no end date invented
  expect(c[2]).toMatchObject({ type: 'health_insurance', provider: 'CZ', end_date: null });
  const all = q(raw, `select * from commitments order by id`);
  const byLabel = Object.fromEntries(all.map((r) => [r.label, r]));
  // the surplus contract 2 becomes its own fixed cost (no debit of "Oud": amount unknown)
  expect(byLabel['Energie · Oud']).toMatchObject({ amount_cents: 0, amount_unknown: 1, type: 'energy', provider: 'Oud', confirmed: 1, active: 1 });
  // Odido: amount and day from its latest debit, category from it
  expect(byLabel['Mobiel · Odido']).toMatchObject({ amount_cents: 2750, due_day: 15, category_id: 3, amount_unknown: 0, type: 'phone', end_date: '2027-01-15', cadence: 'monthly' });
  expect(byLabel['Mobiel · Lebara']).toMatchObject({ amount_cents: 0, amount_unknown: 1, due_day: null, end_date: null });
  // an inactive (deleted) contract is not carried over; the manual flag keeps detection from withdrawing the new rows
  expect(byLabel['Gone']).toBeUndefined();
  expect(JSON.parse(byLabel['Mobiel · Odido'].detected_json)).toEqual({ manual: true });
  expect(all).toHaveLength(5);
});

test('0038 moves the reminders to the fixed cost and clears the "not a contract" memory', () => {
  const raw = seed();
  applyMigration(raw, ID);
  const odido = q(raw, `select id from commitments where label = 'Mobiel · Odido'`)[0].id;
  expect(q(raw, `select dedupe_key k, json_extract(payload_json, '$.route') r from alerts order by id`)).toEqual([
    { k: 'contract_expiring:1:2027-01-16', r: '/plan/fixed/1' }, { k: `contract_expiring:${odido}:2026-12-30`, r: `/plan/fixed/${odido}` },
  ]);
  expect(q(raw, `select key from settings order by key`).map((s) => s.key)).toEqual(['payday']);
  expect(q(raw, `select name from sqlite_master where name like '\\_c1\\_%' escape '\\'`)).toEqual([]);
});
