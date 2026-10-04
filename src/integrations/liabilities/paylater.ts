import cfg from '../../../config/paylater.json';
import { normaliseName } from '@/normalise/merchant';

// One descriptor per pay-later provider (config/paylater.json); every provider list in the app derives from here.
export interface PayLaterDescriptor {
  id: string; // persisted as the liability's provider key (lowercase normalised name)
  name: string; // brand shown as written
  nameTokens: string[]; // tokens payLaterLabel() looks for in a merchant display name (uppercase compare)
  senderDomains: string[]; // BNPL sender regex and the seed senders (the first domain)
  seedSender: boolean;
  extractionMethod: boolean; // an enum member of the mail extraction's payment_method
  methodFoldsInto?: string; // the Inbox method question maps this provider to another one
  jevProvider: boolean; // an option of Jev's provider answer
  paths: ('bank_inference' | 'mail' | 'manual')[];
  promptOrder: number; // the order the categorise prompt names them in
}

const list = (cfg.providers as PayLaterDescriptor[]).slice().sort((a, b) => a.promptOrder - b.promptOrder);
const ids = new Set(list.map((p) => p.id));
if (ids.size !== list.length) throw new Error('config/paylater.json: duplicate provider id');
for (const p of list) if (p.methodFoldsInto && !ids.has(p.methodFoldsInto)) throw new Error(`config/paylater.json: ${p.id} folds into unknown ${p.methodFoldsInto}`);
if (!ids.has(cfg.defaultProvider)) throw new Error('config/paylater.json: unknown defaultProvider');

export type PayLaterProvider = string;
export const payLaterProviders = (): PayLaterDescriptor[] => list;
export const defaultProviderId = (): string => cfg.defaultProvider;
/** Jev's provider answer: the flagged providers (the non-provider answer options are answerExtras()). */
export const creditProviderIds = (): string[] => list.filter((p) => p.jevProvider).map((p) => p.id);
export const answerExtras = (): string[] => cfg.answerExtras;
export const extractionMethods = (): string[] => list.filter((p) => p.extractionMethod).map((p) => p.id);
// Today every extraction method is a debt method; the other debt kinds (pay_later_30 ...) are not providers.
export const debtMethods = (): string[] => extractionMethods();
export const promptNames = (): string => list.map((p) => p.name).join(', ');
export const seedSenderEntries = (): { addressPattern: string; displayName: string }[] =>
  list.filter((p) => p.seedSender && p.senderDomains.length).map((p) => ({ addressPattern: `*@${p.senderDomains[0]}`, displayName: p.name }));

const stems = [...new Set(list.flatMap((p) => p.senderDomains.map((d) => d.split('.')[0])))];
export const bnplSenderDomain = new RegExp(`@(?:[\\w-]+\\.)*(${stems.join('|')})\\.[a-z]+$`, 'i');

export const PAYLATER_PROVIDER_LABEL: Record<string, string> = Object.fromEntries(list.map((p) => [p.id, p.name]));
const isProvider = (p: unknown): p is string => typeof p === 'string' && Object.prototype.hasOwnProperty.call(PAYLATER_PROVIDER_LABEL, p);

// The name a pay-later liability goes by, the same whichever way it came to be: the provider's own name when known
// (TypeSafe Jev's provider answer), else a provider named in the merchant's display name ("Klarna Bank AB" -> Klarna),
// else the display name itself. Its lowercase normalised form is the liability's provider key.
export function payLaterLabel(name: string, provider?: string | null): string {
  if (isProvider(provider)) return PAYLATER_PROVIDER_LABEL[provider];
  const tokens = normaliseName(name).split(' ');
  const named = list.find((p) => p.nameTokens.some((t) => tokens.includes(t)));
  return named ? named.name : name.trim();
}
