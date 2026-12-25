// Five-year perf seed (AGENTS.md §7): the demo fixture (commitments, incomes, budgets, goals, liabilities…) plus
// ~20k transactions over 60 months, 1.5k receipts x 12 lines, products, alerts, tasks, mail, BNPL purchases.
// Deterministic (a fixed-seed PRNG and a fixed NOW). Build it once per test file (beforeAll): it takes a few
// seconds; `clonePerfDb` copies a built seed in milliseconds for a test that writes.
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { schema } from '@/data/schema';
import type { Db } from '@/data/db';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { seedTaxonomy } from '@/data/seed';
// The merchants of the seed rules the app shipped before Winkels (32d1ae1): names and categories only, so the seed
// stays the one the before/after numbers were measured on. [merchant key, display name, category key]
import merchantList from './perfMerchants.json';

export const NOW = new Date('2026-09-28T09:00:00Z');
const MONTHS = 60;

function prng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const iso = (d: Date) => d.toISOString().slice(0, 10);

export async function buildPerfSeed() {
  const { db, raw } = makeTestDb();
  await seedDemo(db, null);
  await seedTaxonomy(db);
  const rnd = prng(42);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];

  const cat = new Map((raw.prepare('select id, key from categories').all() as { id: number; key: string }[]).map((r) => [r.key, r.id]));
  const subs = raw.prepare(`select s.id, s.name, c.key from subcategories s join categories c on c.id = s.category_id`).all() as { id: number; name: string; key: string }[];
  const grocerySubs = subs.filter((s) => s.key === 'boodschappen');
  // Without the demo's yearly costs (Clarity C6): they have no monthly debit, and the seed stays the one the numbers were measured on.
  const commits = raw.prepare('select id, category_id as categoryId, amount_cents as amountCents, due_day as dueDay, label from commitments where active = 1 and cadence <> \'yearly\'').all() as { id: number; categoryId: number; amountCents: number; dueDay: number | null; label: string }[];
  const primary = raw.prepare('select id, amount_cents as a from income_sources where is_primary = 1').get() as { id: number; a: number } | undefined;
  const accountIds = (raw.prepare('select id from accounts').all() as { id: number }[]).map((r) => r.id);

  // merchants: the former seed rules' merchants plus 150 unknown shops on variable categories
  const variableKeys = ['boodschappen', 'uiteten', 'bezorgd', 'koffie', 'vervoer', 'kleding', 'overig', 'verzorging', 'huishouden', 'elektronica', 'vermaak', 'hobby', 'cadeaus', 'parkeren', 'ov'];
  const merchants = [
    ...(merchantList as [string, string, string][]).map(([key, name, categoryKey]) => ({ key, name, cat: cat.get(categoryKey)! })),
    ...Array.from({ length: 150 }, (_, i) => ({ key: `name:SHOP ${i}`, name: `Winkel ${['De Hoek', 'Centrum', 'Van Dijk', 'Het Plein', 'Zuid'][i % 5]} ${i}`, cat: cat.get(variableKeys[i % variableKeys.length])! })),
  ].filter((m) => m.cat != null && !m.key.startsWith('transfer'));
  const groceryStores = [{ key: 'name:ALBERT HEIJN', name: 'Albert Heijn', src: 'ah' }, { key: 'name:LIDL', name: 'Lidl', src: 'lidl' }, { key: 'name:JUMBO', name: 'Jumbo', src: 'jumbo' }];

  // products: 240 across the grocery subcategories
  const units = ['kg', 'l', 'pc'];
  const insProduct = raw.prepare('insert into products (subcategory_id, canonical_name, unit, created_at) values (?, ?, ?, ?)');
  const products: { id: number; sub: number; name: string; unit: string }[] = [];
  raw.transaction(() => {
    for (let i = 0; i < 240; i++) {
      const s = grocerySubs[i % grocerySubs.length];
      const name = `${s.name} product ${i}`;
      const unit = units[i % 3];
      const r = insProduct.run(s.id, name, unit, 't');
      products.push({ id: Number(r.lastInsertRowid), sub: s.id, name, unit });
    }
  })();

  const insTx = raw.prepare(`insert into transactions (account_id, booking_date, amount_cents, currency, description_raw, merchant_key, display_name, category_id, category_source,
      commitment_id, income_source_id, source, dedupe_hash, needs_review, subcategory_id, created_at, counterparty_name) values (?, ?, ?, 'EUR', ?, ?, ?, ?, 'rule', ?, ?, 'camt', ?, ?, ?, ?, ?)`);
  const insReceipt = raw.prepare(`insert into receipts (source, external_id, merchant, store, purchased_at, total_cents, transaction_id, match_confidence, status, created_at) values (?, ?, ?, ?, ?, ?, ?, 0.95, 'confirmed', ?)`);
  const insItem = raw.prepare(`insert into receipt_items (receipt_id, name, canonical_name, qty, unit_price_cents, line_total_cents, item_kind, category_id, product_id, subcategory_id, quantity_norm, unit_norm) values (?, ?, ?, ?, ?, ?, 'staple', ?, ?, ?, ?, ?)`);
  // About one line in ten is not classified yet: a name and a price, no product, subcategory or kind (Money reads it as
  // its debit's "Other"). Every tenth line, so the random sequence, and with it the rest of the seed, stays as it was. They are
  // flagged for review: unflagged ones would also be retried by every sync's classifyPending, which the sync cases time.
  const insUnclassified = raw.prepare('insert into receipt_items (receipt_id, name, qty, unit_price_cents, line_total_cents, needs_review) values (?, ?, ?, ?, ?, 1)');
  let lineN = 0;
  const linkTx = raw.prepare('update transactions set receipt_id = ? where id = ?');

  let n = 0; let receiptsN = 0;
  const start = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() - MONTHS + 1, 1));
  raw.transaction(() => {
    for (let m = 0; m < MONTHS; m++) {
      const monthStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + m, 1));
      const daysIn = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0)).getUTCDate();
      const lastDay = m === MONTHS - 1 ? NOW.getUTCDate() : daysIn;
      const day = (d: number) => iso(new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth(), Math.min(d, lastDay))));
      const tx = (date: string, cents: number, key: string, name: string, catId: number | null, commitmentId: number | null = null, incomeId: number | null = null, sub: number | null = null) => {
        n++;
        const r = insTx.run(accountIds[n % 7 === 0 && accountIds.length > 1 ? 1 : 0], date, cents, `BEA, Betaalpas ${name.toUpperCase()} PAS123 NR:${n}`, key, name, catId, commitmentId, incomeId, `perf-${n}`, rnd() < 0.02 ? 1 : 0, sub, `${date}T06:00:00.000Z`, name);
        return Number(r.lastInsertRowid);
      };
      // salary
      if (primary) tx(day(24), primary.a, 'name:WERKGEVER', 'Werkgever B.V.', cat.get('inkomen') ?? null, null, primary.id);
      // fixed costs
      for (const c of commits) if (c.dueDay != null || true) tx(day(c.dueDay ?? 5), -c.amountCents, `commit:${c.id}`, c.label, c.categoryId, c.id);
      // grocery receipts: 25 per month, each paid by a debit
      for (let k = 0; k < 25; k++) {
        const d = day(1 + Math.floor(rnd() * lastDay));
        const store = pick(groceryStores);
        const lines = Array.from({ length: 12 }, () => {
          const p = pick(products);
          const qty = 1 + Math.floor(rnd() * 3);
          const unitPrice = 50 + Math.floor(rnd() * 600);
          return { p, qty, unitPrice, total: qty * unitPrice };
        });
        const total = lines.reduce((a, l) => a + l.total, 0);
        const txId = tx(d, -total, store.key, store.name, cat.get('boodschappen')!, null, null, null);
        receiptsN++;
        const rid = Number(insReceipt.run(store.src, `perf-r-${receiptsN}`, store.name, `${store.name} Centrum`, `${d}T17:41:00.000Z`, total, txId, 't').lastInsertRowid);
        linkTx.run(rid, txId);
        for (const l of lines) if (++lineN % 10 === 0) insUnclassified.run(rid, l.p.name.toUpperCase(), l.qty, l.unitPrice, l.total);
          else insItem.run(rid, l.p.name.toUpperCase(), l.p.name, l.qty, l.unitPrice, l.total, cat.get('boodschappen')!, l.p.id, l.p.sub, l.qty * 0.5, l.p.unit);
      }
      // variable spend: fill to ~333 per month
      const target = Math.round((20000 / MONTHS) * (m + 1)) - n;
      for (let k = 0; k < target; k++) {
        const mm = pick(merchants);
        tx(day(1 + Math.floor(rnd() * lastDay)), -(100 + Math.floor(rnd() * 8000)), mm.key, mm.name, rnd() < 0.03 ? null : mm.cat);
      }
    }
  })();

  // open cycles for every month (the rollover closes them), alerts, tasks, mail, BNPL purchases, wishlist
  const insAlert = raw.prepare(`insert into alerts (kind, dedupe_key, payload_json, severity, created_at, acknowledged_at, scheduled_for) values (?, ?, ?, ?, ?, ?, ?)`);
  const kinds: [string, string][] = [
    ['daily_allowance', '{"perDayEuros":23,"daysLeft":11,"fixedCovered":true}'],
    ['commitment_due', '{"label":"Huur","amountCents":115000,"dueDate":"2026-09-24","balanceAfterCents":67000}'],
    ['pace_warn', '{"label":"Boodschappen","spentCents":31000,"limitCents":42000}'],
    ['large_transaction', '{"label":"MediaMarkt","amountCents":64900}'],
    ['commitment_amount_changed', '{"label":"Netflix","fromCents":1200,"toCents":1399}'],
    ['refund_received', '{"merchant":"Zalando","cents":3995,"purchasedAt":"2026-09-01"}'],
    ['cycle_summary', '{"start":"2026-07-24","end":"2026-08-23","incomeCents":330000,"spentCents":250000,"savedCents":25000}'],
    ['weekly_review', '{"minutes":2,"todo":4}'],
  ];
  const insAcct = raw.prepare(`insert into mail_accounts (provider, address, display, status, secret_ref, created_at) values ('gmail_api', 'me@example.com', 'Me', 'connected', 'x', 't')`);
  const mailAcct = Number(insAcct.run().lastInsertRowid);
  const insMail = raw.prepare(`insert into mail_messages (mail_account_id, message_id, sender, subject, received_at, classification, processed_at, triaged_at) values (?, ?, ?, ?, ?, 'task', ?, ?)`);
  const insTask = raw.prepare(`insert into tasks (source, mail_message_id, kind, title, summary, sender, starts_at, due_at, place, urgency, confidence, status, created_at, done_at) values ('mail', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.9, ?, ?, ?)`);
  const liab = raw.prepare('select id from liabilities limit 1').get() as { id: number } | undefined;
  const insLp = raw.prepare(`insert into liability_purchases (liability_id, merchant, amount_cents, plan, first_due, instalments, remaining_cents, source, created_at) values (?, ?, ?, 'in_3', ?, 3, ?, 'mail', ?)`);
  raw.transaction(() => {
    for (let i = 0; i < 1800; i++) {
      const at = new Date(NOW.getTime() - i * 24 * 3600_000);
      const [k, p] = kinds[i % kinds.length];
      insAlert.run(k, `${k}:perf-${i}`, p, 'info', at.toISOString(), i < 5 ? null : at.toISOString(), null);
    }
    for (let i = 0; i < 600; i++) {
      const at = new Date(NOW.getTime() - (i - 20) * 3 * 24 * 3600_000);
      const mid = Number(insMail.run(mailAcct, `msg-${i}`, 'noreply@tandarts.nl', `Afspraak ${i}`, at.toISOString(), at.toISOString(), at.toISOString()).lastInsertRowid);
      const d = iso(at);
      const open = i < 20;
      insTask.run(mid, i % 2 ? 'appointment' : 'action', `Afspraak tandarts ${i}`, 'Controle', 'noreply@tandarts.nl', i % 2 ? `${d}T10:00` : null, i % 2 ? null : d, 'Utrecht', i % 4, open ? 'open' : 'done', at.toISOString(), open ? null : at.toISOString());
    }
    if (liab) for (let i = 0; i < 120; i++) insLp.run(liab.id, `Shop ${i}`, 3000 + i * 10, iso(new Date(NOW.getTime() - i * 15 * 86400_000)), i < 3 ? 2000 : 0, 't');
  })();
  // cycles for the past 60 months, open: rollover closes them (payday 24)
  const insCycle = raw.prepare('insert or ignore into cycles (start_date, end_date, expected_income_cents, closed) values (?, ?, 0, 0)');
  raw.transaction(() => {
    for (let m = 1; m < MONTHS; m++) {
      const s = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + m - 1, 24));
      const e = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + m, 23));
      if (iso(e) < '2026-08-23') insCycle.run(iso(s), iso(e));
    }
  })();
  raw.prepare(`insert or replace into settings (key, value, updated_at) values ('lastSyncAt', ?, 't')`).run(JSON.stringify(NOW.toISOString()));
  const counts = Object.fromEntries(['transactions', 'receipts', 'receipt_items', 'alerts', 'tasks', 'mail_messages', 'products', 'liability_purchases', 'cycles', 'commitments', 'merchant_rules'].map((t) => [t, (raw.prepare(`select count(*) n from ${t}`).get() as { n: number }).n]));

  return { db, raw, counts };
}

export type PerfSeed = Awaited<ReturnType<typeof buildPerfSeed>>;

/** A private copy of a built seed (serialize + open), for a test that changes rows. */
export function clonePerfDb(raw: Database.Database): { raw: Database.Database; db: Db } {
  const copy = new Database(raw.serialize());
  copy.pragma('foreign_keys = ON');
  return { raw: copy, db: drizzle(copy, { schema }) as unknown as Db };
}
