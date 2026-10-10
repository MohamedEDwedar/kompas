// Mail senders proposed for confirmation (prototype/parts/4b-extra-screens.html Screen/PlanConfirm-Senders,
// two SenderCards). No inbox/sender ingestion table exists yet (Phase 2 — same "ponytail" note as
// getHubCounts's own senders:0 for a real, non-demo database), so this is demo-only fixture data, same
// convention as candidates.ts. `meta` is the literal Dutch source line (SenderCard.tsx translates it
// itself via `tr()`); `ordersRead` feeds the "Afzender toegevoegd, N bestellingen gelezen" toast
// (compose.ts's senderAdded).
export interface SenderRaw {
  id: number;
  name: string;
  avatarKey: string;
  initials: string;
  meta: string;
  ordersRead: number;
}

export const SENDERS: SenderRaw[] = [
  { id: 1, name: 'bol.com', avatarKey: 'kleding', initials: 'BC', meta: "noreply@bol.com · 'Je bestelling 12345' · 11 sep", ordersRead: 6 },
  { id: 2, name: 'Thuisbezorgd', avatarKey: 'uiteten', initials: 'TB', meta: "no-reply@thuisbezorgd.nl · 'Bestelbevestiging #88213' · 9 sep", ordersRead: 3 },
];

// Settings → E-mail's allow-list (prototype/parts/4c-extra-screens.html Screen/SettingsMail: "12 actief",
// five rows, "… 7 meer", "Geblokkeerd · 1"). Until Phase 6c's `mail_senders` table these rows are the demo
// data the screen's counts are computed from (closeout #54). The five shown rows carry their prototype sub
// line (a string id); the seven hidden ones are the rest of Phase 6c's seed allow-list, minus Thuisbezorgd,
// which the demo proposes instead. The blocked sender is the prototype's fictional "Promo Deals" (Inbox → E-mail → Blocked).
export interface MailSenderRaw {
  name: string;
  status: 'active' | 'blocked';
  initials?: string;
  categoryKey?: string;
  subId?: string;
  // A real sender (Phase 6c): its address pattern, shown as it is.
  sub?: string;
}
const hidden = (name: string): MailSenderRaw => ({ name, status: 'active' });
export const MAIL_SENDERS: MailSenderRaw[] = [
  { name: 'bol.com', status: 'active', initials: 'BC', categoryKey: 'kleding', subId: 'noreply-bol-com-14-receipts' },
  { name: 'Klarna', status: 'active', initials: 'KL', categoryKey: 'openstaand', subId: 'klarna-com-9-messages' },
  { name: 'Coolblue', status: 'active', initials: 'CB', categoryKey: 'uiteten', subId: 'no-reply-coolblue-nl-2-receipts' },
  { name: 'Netflix', status: 'active', initials: 'NF', categoryKey: 'abonnementen', subId: 'info-netflix-com-invoices' },
  { name: 'Tikkie', status: 'active', initials: 'TK', categoryKey: 'overig', subId: 'noreply-tikkie-me-payments' },
  hidden('Zalando'), hidden('Amazon'), hidden('Riverty'), hidden('in3'), hidden('Jumbo'), hidden('Albert Heijn'), hidden('PayPal'),
  { name: 'Promo Deals', status: 'blocked', initials: 'PR', categoryKey: 'overig', sub: 'news@promodeals.nl' },
];
