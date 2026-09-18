/*
 * Alert copy in this app is prototype-driven literal text (each demo alert has its own fixed sentence in
 * i18n/nl.json, e.g. "Bon van Lidl te controleren"), not a generic template engine — there is no rule in
 * patterns.json for "Bon van {merchant} te controleren" the way there is for "vaste last {label}". This is
 * demo data (keyed on the fixture's own `dedupeKey` values), not repo logic, so it lives here rather than
 * in src/data/repos/alerts.ts: `listAlerts` uses it only for `link` (no i18n import needed for that), and
 * `useInbox` (src/hooks/useInbox.ts) uses it for the translated `title`/`body`.
 */
export interface AlertCopyEntry {
  titleId: string;
  bodyId: string;
  link: string;
}

export const ALERT_COPY: Record<string, AlertCopyEntry> = {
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
