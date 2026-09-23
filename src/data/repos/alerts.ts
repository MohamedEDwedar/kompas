import { count, desc, isNull } from 'drizzle-orm';
import type { Db } from '../db';
import { alerts } from '../schema';
import { ALERT_COPY } from '../demo/alertCopy';

export interface AlertRow {
  id: number;
  kind: string;
  dedupeKey: string;
  payloadJson: string;
  createdAt: string;
  readAt: string | null;
  tone: 'default' | 'warn' | 'critical';
  link: string | null;
  toastId: string | null;
}

const SEVERITY_TONE: Record<string, AlertRow['tone']> = { info: 'default', warn: 'warn', critical: 'critical' };

/** Raw rows only — no i18n here; `useInbox` (src/hooks/useInbox.ts) resolves the translated title/body. */
export async function listAlerts(db: Db): Promise<AlertRow[]> {
  const rows = await db.select().from(alerts).orderBy(desc(alerts.createdAt));
  return rows.map((a) => ({
    id: a.id,
    kind: a.kind,
    dedupeKey: a.dedupeKey,
    payloadJson: a.payloadJson,
    createdAt: a.createdAt,
    readAt: a.acknowledgedAt,
    tone: SEVERITY_TONE[a.severity] ?? 'default',
    link: ALERT_COPY[a.dedupeKey]?.link ?? null,
    toastId: ALERT_COPY[a.dedupeKey]?.toastId ?? null,
  }));
}

/** Today's bell-icon badge count. */
export async function countUnreadAlerts(db: Db): Promise<number> {
  const [row] = await db.select({ n: count() }).from(alerts).where(isNull(alerts.acknowledgedAt));
  return row?.n ?? 0;
}
