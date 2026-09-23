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
  link: string | null;
  // Set only for an alert that is interactive but has nowhere to navigate — prototype/parts/4-insights-settings.html's
  // Energie row is the one demo case (`onclick="toast(...)"`, not `go(...)`). Every other alert with `link: null`
  // (Zalando, "€ 23 vandaag", Sparen, Koffie, APK, Ziggo, Bankkoppeling) has no onclick at all in the prototype —
  // AlertRow renders those as plain, unpressable rows (useInbox/Inbox.tsx).
  toastId?: string;
}

export const ALERT_COPY: Record<string, AlertCopyEntry> = {
  'commitment_detected:11': {
    titleId: 'nieuwe-vaste-last-gevonden-disney-eur-9',
    bodyId: 'gezien-3-laatste-11-sep-bevestig-in-plan',
    link: '/plan/confirm',
  },
  // task-11-brief.md controller ruling 1: the prototype's own `/scan/review/demo-lidl-34-18` is stale —
  // receipt id 1 (this one) lives at `/scan/review/1` (Task 10).
  'receipt_needs_review:1': {
    titleId: 'bon-van-lidl-te-controleren',
    bodyId: 'som-artikelen-wijkt-eur-0-50-af-van-het-totaal',
    link: '/scan/review/1',
  },
  // The prototype's Energie row toasts instead of navigating (`onclick="toast('Energie loopt af 1
  // mrt, opzegtermijn 30 dagen')"`) — a different sentence from its own small-text body below.
  'contract_ending:1': {
    titleId: 'energiecontract-loopt-af-op-1-mrt',
    bodyId: 'opzegtermijn-tot-30-jan-vergelijk-aanbieders',
    link: null,
    toastId: 'energie-loopt-af-1-mrt-opzegtermijn-30-dagen',
  },
  'purchase_unmatched:demo-bol-103': {
    titleId: 'bol-com-eur-103-niet-gezien-op-je-bankrekening',
    bodyId: 'betaald-met-cadeaukaart-of-contant-anders-verval',
    link: '/purchases/demo-bol-103',
  },
  'commitment_changed:9': {
    titleId: 'netflix-eur-12-eur-13-99',
    bodyId: 'nieuwe-factuur-via-e-mail-vaste-last-bijgewerkt',
    link: '/plan/fixed',
  },
  // These seven (savings_missing, refund_matched, daily_balance, spending_pattern, provision_shortfall,
  // commitment_paid, bank_session_renewed) are all the prototype's plain read rows with no onclick at
  // all — link: null, no toastId, so Inbox.tsx renders them unpressable.
  'savings_missing:2026-08-24': {
    titleId: 'sparen-niet-gezien-deze-periode',
    bodyId: 'eur-250-naar-buffer-verwacht-na-24-aug',
    link: null,
  },
  'refund_matched:demo-zalando': {
    titleId: 'zalando-eur-39-95-teruggestort',
    bodyId: 'verrekend-met-de-aankoop-van-2-sep',
    link: null,
  },
  'daily_balance:2026-09-12': {
    titleId: 'eur-23-vandaag',
    bodyId: 'nog-12-dagen-tot-salaris-vaste-lasten-zijn-gedek',
    link: null,
  },
  'spending_pattern:koffie': {
    titleId: 'koffie-buiten-de-deur-eur-38-deze-periode',
    bodyId: '9-keer-mediaan-eur-4-20-grootste-lek',
    link: null,
  },
  'provision_shortfall:apk': {
    titleId: 'apk-onderhoud-over-24-dagen-niet-gedekt',
    bodyId: 'eur-400-verwacht-eur-264-opzij',
    link: null,
  },
  'commitment_paid:ziggo-2026-09-10': {
    titleId: 'ziggo-eur-52-betaald',
    bodyId: 'zoals-verwacht-op-10-sep',
    link: null,
  },
  'bank_session_renewed:1': {
    titleId: 'bankkoppeling-verlengd',
    bodyId: 'verbonden-tot-12-mrt-2',
    link: null,
  },
};
