import type { Href } from 'expo-router';
import type { PaymentTarget } from '@/engine/agenda';

// Where a payment row opens (spec §4: "tapping one opens its fixed cost or outstanding item"). One place; C3 and C6 rename routes here.
// A shared fixed cost carries a synthetic negative id (applyShares): it has no page of its own, so it opens Shared costs.
export function paymentRoute(t: PaymentTarget): Href {
  switch (t.type) {
    case 'commitment': return t.id < 0 ? '/plan/shared' : `/plan/fixed/${t.id}`;
    case 'liability': return '/plan/outstanding';
    case 'provision':
    case 'calendar': return '/plan/provisions';
  }
}
