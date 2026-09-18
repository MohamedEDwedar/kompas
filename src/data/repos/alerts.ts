import { desc, isNull } from 'drizzle-orm';
import { t } from '@/i18n';
import type { Db } from '../db';
import { alerts } from '../schema';

export interface AlertRow {
  id: number;
  kind: string;
  title: string;
  body: string;
  createdAt: string;
  readAt: string | null;
  tone: 'default' | 'warn' | 'critical';
  link: string | null;
}

const SEVERITY_TONE: Record<string, AlertRow['tone']> = { info: 'default', warn: 'warn', critical: 'critical' };

/*
 * Alert copy in this app is prototype-driven literal text (each demo alert has its own fixed sentence in
 * i18n/nl.json, e.g. "Bon van Lidl te controleren"), not a generic template engine — there is no rule in
 * patterns.json for "Bon van {merchant} te controleren" the way there is for "vaste last {label}". So this
 * table maps each fixture alert's `dedupeKey` straight to its two matching dictionary ids, found by grepping
 * nl.json for the alert's own payload values. A kind with no row here (a future, non-demo alert) still
 * renders: the fallback below falls back to the raw `kind` string rather than throwing.
 */
const BY_DEDUPE_KEY: Record<string, { titleId: string; bodyId: string; link: string }> = {
  'commitment_detected:11': {
    titleId: 'nieuwe-vaste-last-gevonden-disney-eur-9',
    bodyId: 'gezien-3-laatste-11-sep-bevestig-in-plan',
    link: '/plan/confirm',
  },
  'receipt_needs_review:1': {
    titleId: 'bon-van-lidl-te-controleren',
    bodyId: 'som-artikelen-wijkt-eur-0-50-af-van-het-totaal',
    link: '/receipts/1',
  },
  'contract_ending:1': {
    titleId: 'energiecontract-loopt-af-op-1-mrt',
    bodyId: 'energie-loopt-af-1-mrt-opzegtermijn-30-dagen',
    link: '/plan/contracts',
  },
  'purchase_unmatched:demo-bol-103': {
    titleId: 'bol-com-eur-103-niet-gezien-op-je-bankrekening',
    bodyId: 'betaald-met-cadeaukaart-of-contant-anders-verval',
    link: '/purchases/demo-bol-103',
  },
  'commitment_changed:9': {
    titleId: 'netflix-eur-12-eur-13-99',
    bodyId: '',
    link: '/plan/fixed',
  },
  'savings_missing:2026-08-24': {
    titleId: 'sparen-niet-gezien-deze-periode',
    bodyId: 'eur-250-naar-buffer-verwacht-na-24-aug',
    link: '/plan/goals',
  },
  'bank_session_renewed:1': {
    titleId: 'bankkoppeling-verlengd',
    bodyId: 'toestemming-geldig-tot-12-mrt-2027',
    link: '/settings/banks',
  },
};

export async function listAlerts(db: Db): Promise<AlertRow[]> {
  const rows = await db.select().from(alerts).orderBy(desc(alerts.createdAt));
  return rows.map((a) => {
    const known = BY_DEDUPE_KEY[a.dedupeKey];
    return {
      id: a.id,
      kind: a.kind,
      title: known ? t(known.titleId) : a.kind,
      body: known && known.bodyId ? t(known.bodyId) : '',
      createdAt: a.createdAt,
      readAt: a.acknowledgedAt,
      tone: SEVERITY_TONE[a.severity] ?? 'default',
      link: known?.link ?? null,
    };
  });
}

/** Today's bell-icon badge count. */
export async function countUnreadAlerts(db: Db): Promise<number> {
  const rows = await db.select({ id: alerts.id }).from(alerts).where(isNull(alerts.acknowledgedAt));
  return rows.length;
}
