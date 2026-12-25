import type { SharedType } from './records';

// The allowlist guard: only these fields ever leave the phone. Everything else stays local.
const PURCHASE_FIELDS = ['merchant', 'purchasedAt', 'totalCents', 'currency', 'categoryKey', 'items'] as const; // items: [{ name, qty, lineTotalCents }]
export const SHAREABLE_FIELDS: Record<Exclude<SharedType, 'member'>, readonly string[]> = {
  list: ['name', 'rhythm', 'startsOn', 'endsOn', 'status', 'chosenPlan', 'shoppingDay'], // never `stores` (merchant keys can be iban: keys)
  listItem: ['listShareId', 'text', 'productName', 'qty', 'unit', 'always', 'checked', 'checkedAt', 'origin', 'sort'],
  wish: ['label', 'amountCents', 'categoryKey', 'url', 'createdAt', 'status', 'decidedAt'], // never transactionId; decideAfter is per phone
  purchase: PURCHASE_FIELDS,
  receipt: PURCHASE_FIELDS, // an own mail receipt: the same facts as a purchase, never the order id, mail reference, raw JSON, method or bank link
  goal: ['label', 'targetCents', 'monthlyContributionCents', 'deadline', 'manualBalanceCents', 'active'], // never savingsAccountId, isBuffer
  split: ['kind', 'label', 'amountCents', 'payerId', 'mode', 'percents', 'shares', 'purchaseShareId', 'since', 'until', 'cadence', 'dueDay', 'dueMonth', 'categoryKey'], // never attachedId (the local commitment or purchase)
  settle: ['fromId', 'toId', 'amountCents', 'day'], // never transactionId (the matched bank credit)
  task: ['kind', 'title', 'summary', 'startsAt', 'endsAt', 'dueAt', 'dueTime', 'place', 'notes', 'status', 'doneAt'], // owner-typed only; never alertMode (an alert is per phone)
};
// A member's public key is public by nature; it travels so any member can seal a rotated key to them (an insider could announce a fake key, but an insider already holds the key).
const MEMBER_FIELDS: readonly string[] = ['name', 'color', 'publicKey', 'splitIncomeCents', 'joinedAt']; // the income only ever from its own member (members.ts vets it)

/** Names that identify a local row, a bank or a mail: a change carrying one is a bug, never silently dropped. */
export const FORBIDDEN_FIELDS: ReadonlySet<string> = new Set([
  'id', 'localId', 'transactionId', 'receiptId', 'messageRef', 'rawJson', 'sender', 'sourceRef', 'merchantKey', 'iban', 'savingsAccountId', 'stores',
  'orderId', 'attachedId', 'dedupeHash', 'liabilityId', 'isBuffer', 'mailMessageId', 'countedOn',
]);

export const shareableFields = (type: SharedType): readonly string[] => (type === 'member' ? MEMBER_FIELDS : SHAREABLE_FIELDS[type]);

export class ShareLeakError extends Error {
  constructor(public readonly type: SharedType, public readonly field: string) {
    super(`share leak: field "${field}" must never be shared (${type})`); // the field's name only, never its value
    this.name = 'ShareLeakError';
  }
}

/** Throws on a forbidden field. Other fields outside the allowlist are local-only; `onlyShareable` drops them. */
export function assertShareable(type: SharedType, fields: Record<string, unknown>): void {
  for (const k of Object.keys(fields)) if (FORBIDDEN_FIELDS.has(k)) throw new ShareLeakError(type, k);
}

export function onlyShareable(type: SharedType, fields: Record<string, unknown>): Record<string, unknown> {
  const ok = new Set(shareableFields(type));
  return Object.fromEntries(Object.entries(fields).filter(([k]) => ok.has(k)));
}
