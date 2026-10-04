import cfg from '../../../config/mail.json';
import * as gmail from './providers/gmail';
import * as graph from './providers/graph';
import type { MailProvider, MailProviderDescriptor } from './types';

// Which mail vendors Kompas knows and lists: config/mail.json `providers`, in order (`enabled: false` hides one from
// the lists but keeps it known, for mailboxes already connected). A new vendor is one folder in providers/ exporting
// `provider` and `descriptor`, one line in ADAPTERS and one in the config.
export interface MailAdapter { provider: MailProvider; descriptor: MailProviderDescriptor }
const ADAPTERS: MailAdapter[] = [gmail, graph];
const KNOWN = new Map(ADAPTERS.map((a) => [a.descriptor.id, a]));

const listed = (cfg as { providers: { id: string; enabled?: boolean }[] }).providers.filter((p) => {
  if (!KNOWN.has(p.id)) throw new Error(`mail: no adapter "${p.id}" (config/mail.json providers); known: ${[...KNOWN.keys()].join(', ')}`);
  return p.enabled !== false;
}).map((p) => KNOWN.get(p.id)!);

export const mailProviders = (): MailProvider[] => listed.map((a) => a.provider);
export const descriptors = (): MailProviderDescriptor[] => listed.map((a) => a.descriptor);
/** Any known provider, disabled ones included (an existing mailbox keeps working). */
export const mailProviderOf = (id: string): MailAdapter | undefined => KNOWN.get(id);
/** The same, for an id the database holds: an unknown one is a bug, not a case. */
export function mailAdapter(id: string): MailAdapter {
  const a = KNOWN.get(id);
  if (!a) throw new Error(`mail: unknown provider "${id}"`);
  return a;
}
export const isMailProviderId = (id: string): boolean => KNOWN.has(id);
