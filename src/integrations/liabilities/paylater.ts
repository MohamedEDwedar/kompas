import cfg from '../../../config/paylater.json';
import type { OptionSpec } from '@/integrations/classifier';
import { normaliseName } from '@/normalise/merchant';

// One descriptor per pay-later provider (config/paylater.json); every provider list in the app derives from here.
export const PAYLATER_IDS = ['klarna', 'riverty', 'in3', 'afterpay', 'billink'] as const;
/** The provider ids as a literal union, so a typo fails tsc; a test pins it equal to config/paylater.json. */
export type PayLaterProvider = (typeof PAYLATER_IDS)[number];

export interface PayLaterDescriptor {
  id: PayLaterProvider; // persisted as the liability's provider key (lowercase normalised name)
  name: string; // brand shown as written
  nameTokens: string[]; // tokens payLaterLabel() looks for in a merchant display name (uppercase compare)
  senderDomains: string[]; // BNPL sender regex and the seed senders (the first domain)
  seedSender: boolean;
  extractionMethod: boolean; // an enum member of the mail extraction's payment_method
  methodFoldsInto?: PayLaterProvider; // the Inbox method question maps this provider to another one
  plans?: ('pay_later_30' | 'pay_in_3')[]; // the other pay-later kinds the Inbox method question tells this provider apart from
  methodHint?: OptionSpec; // this provider's option in the Inbox method question (default: its name)
  jevHint?: OptionSpec; // this provider's option in Jev's provider answer (default: its name)
  jevProvider: boolean; // an option of Jev's provider answer
  paths: ('bank_inference' | 'mail' | 'manual')[];
  promptOrder: number; // the order the categorise prompt names them in
}

const list = (cfg.providers as PayLaterDescriptor[]).slice().sort((a, b) => a.promptOrder - b.promptOrder);
const ids = new Set<string>(list.map((p) => p.id));
if (ids.size !== list.length) throw new Error('config/paylater.json: duplicate provider id');
for (const p of list) if (p.methodFoldsInto && !ids.has(p.methodFoldsInto)) throw new Error(`config/paylater.json: ${p.id} folds into unknown ${p.methodFoldsInto}`);
if (!ids.has(cfg.defaultProvider)) throw new Error('config/paylater.json: unknown defaultProvider');

export const payLaterProviders = (): PayLaterDescriptor[] => list;
export const defaultProviderId = (): PayLaterProvider => cfg.defaultProvider as PayLaterProvider;
/** Jev's provider answer: the flagged providers (the non-provider answer options are answerExtras()). */
export const creditProviderIds = (): string[] => list.filter((p) => p.jevProvider).map((p) => p.id);
export const answerExtras = (): string[] => cfg.answerExtras;
export const extractionMethods = (): string[] => list.filter((p) => p.extractionMethod).map((p) => p.id);
export const OTHER_DEBT_METHODS = ['pay_later_30', 'pay_in_3', 'financing'];
/** Methods that make a debt: the extraction providers and the pay-later kinds no known provider covers. */
export const debtMethods = (): string[] => [...extractionMethods(), ...OTHER_DEBT_METHODS];
export const promptNames = (): string => list.map((p) => p.name).join(', ');
/** "Klarna, Riverty or in3": the names of the given providers, the last one joined by `or`. */
export const nameList = (ps: PayLaterDescriptor[]): string => (ps.length < 2 ? ps.map((p) => p.name).join('') : `${ps.slice(0, -1).map((p) => p.name).join(', ')} or ${ps[ps.length - 1].name}`);
/** "Riverty or AfterPay (riverty)": a provider and the ones that fold into it, with its id. */
export const methodRef = (p: PayLaterDescriptor): string => `${nameList([p, ...list.filter((q) => q.methodFoldsInto === p.id)])} (${p.id})`;
/** The classifier option for a provider: its configured wording, else its name. */
export const optionFor = (p: PayLaterDescriptor, which: 'methodHint' | 'jevHint'): OptionSpec => p[which] ?? { what: `${p.name}.` };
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
