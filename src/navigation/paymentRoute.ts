import type { Href } from 'expo-router';
import type { PaymentTarget } from '@/engine/agenda';

// Where a payment row opens (spec §4: "tapping one opens its fixed cost or outstanding item"): the Agenda's, Due's and Coming up's.
// A shared fixed cost carries a synthetic negative id (applyShares): it has no page of its own, so it opens Shared costs.
// Null: nowhere. A calendar reminder's page (Provisions) is gone.
export function paymentRoute(t: PaymentTarget): Href | null {
  switch (t.type) {
    case 'commitment': return t.id < 0 ? '/plan/shared' : `/plan/fixed/${t.id}`;
    case 'liability': return '/plan/outstanding';
    case 'calendar': return null;
  }
}
