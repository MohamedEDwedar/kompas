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
