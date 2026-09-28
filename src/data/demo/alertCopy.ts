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
    titleId: 'new-fixed-cost-found-disney-eur-9',
    bodyId: 'seen-3-last-11-sep-confirm-in-plan',
    link: '/plan/confirm',
  },
  // task-11-brief.md controller ruling 1: the prototype's own `/scan/review/demo-lidl-34-18` is stale —
  // receipt id 1 (this one) lives at `/scan/review/1` (Task 10).
  'receipt_needs_review:1': {
    titleId: 'lidl-receipt-to-check',
    bodyId: 'item-sum-differs-eur-0-50-from-the-total',
    link: '/scan/review/1',
  },
  // The prototype's Energie row toasts instead of navigating (`onclick="toast('Energie loopt af 1
  // mrt, opzegtermijn 30 dagen')"`) — a different sentence from its own small-text body below.
  'contract_ending:1': {
    titleId: 'energy-contract-ends-on-1-mar',
    bodyId: 'notice-period-until-30-jan-compare-providers',
    link: null,
    toastId: 'energy-ends-1-mar-30-days-notice',
  },
  'purchase_unmatched:demo-bol-103': {
    titleId: 'bol-com-eur-103-not-seen-on-your-bank-account',
    bodyId: 'paid-with-a-gift-card-or-cash-otherwise-the-purc',
    link: '/purchases/demo-bol-103',
  },
  'commitment_changed:9': {
    titleId: 'netflix-eur-12-eur-13-99',
    bodyId: 'new-invoice-via-e-mail-fixed-cost-updated',
    link: '/plan/fixed',
  },
  // These seven (savings_missing, refund_matched, daily_balance, spending_pattern, provision_shortfall,
  // commitment_paid, bank_session_renewed) are all the prototype's plain read rows with no onclick at
  // all — link: null, no toastId, so Inbox.tsx renders them unpressable.
  'savings_missing:2026-08-24': {
    titleId: 'savings-not-seen-this-period',
    bodyId: 'eur-250-to-buffer-expected-after-24-aug',
    link: null,
  },
  'refund_matched:demo-zalando': {
    titleId: 'zalando-eur-39-95-refunded',
    bodyId: 'offset-against-the-purchase-of-2-sep',
    link: null,
  },
  'daily_balance:2026-09-12': {
    titleId: 'eur-23-today',
    bodyId: '12-days-to-payday-fixed-costs-are-covered',
    link: null,
  },
  'spending_pattern:koffie': {
    titleId: 'coffee-out-eur-38-this-period',
    bodyId: '9-times-median-eur-4-20-biggest-leak',
    link: null,
  },
  'provision_shortfall:apk': {
    titleId: 'mot-maintenance-in-24-days-not-covered',
    bodyId: 'eur-400-expected-eur-264-set-aside',
    link: null,
  },
  'commitment_paid:ziggo-2026-09-10': {
    titleId: 'ziggo-eur-52-paid',
    bodyId: 'as-expected-on-10-sep',
    link: null,
  },
  'bank_session_renewed:1': {
    titleId: 'bank-connection-renewed',
    bodyId: 'connected-until-12-mar-2',
    link: null,
  },
};
