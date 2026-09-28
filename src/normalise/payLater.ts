import { normaliseName } from './merchant';

// The name a pay-later liability goes by, the same whichever way it came to be (the automatic ≥ 0.80 path, the
// owner's Yes in the Inbox, or Openstaand picked by hand): the provider's own name when the provider is known
// (TypeSafe Jev's provider answer), else a provider named in the merchant's display name (after the merchant
// normaliser: "Klarna Bank AB" → KLARNA BANK AB → Klarna), else the display name itself. Its lowercase
// normalised form is the liability's provider key, so every path lands on the one liability per provider.
export const PAYLATER_PROVIDER_LABEL = { klarna: 'Klarna', riverty: 'Riverty', in3: 'in3', afterpay: 'AfterPay', billink: 'Billink' } as const;
export type PayLaterProvider = keyof typeof PAYLATER_PROVIDER_LABEL;

const isProvider = (p: unknown): p is PayLaterProvider => typeof p === 'string' && Object.prototype.hasOwnProperty.call(PAYLATER_PROVIDER_LABEL, p);

export function payLaterLabel(name: string, provider?: string | null): string {
  if (isProvider(provider)) return PAYLATER_PROVIDER_LABEL[provider];
  const tokens = normaliseName(name).split(' ');
  const named = (Object.keys(PAYLATER_PROVIDER_LABEL) as PayLaterProvider[]).find((p) => tokens.includes(p.toUpperCase()));
  return named ? PAYLATER_PROVIDER_LABEL[named] : name.trim();
}
