import { descriptors } from '@/integrations/receipts/descriptors';
import { HOSTS } from '@/integrations/receipts/hosts';

// Mounts, once at the app root, the UI host of every enabled receipt source that has one. Static config, so the
// list is computed once.
const MOUNTED = descriptors().filter((d) => HOSTS[d.id]).map((d) => ({ id: d.id, Host: HOSTS[d.id] }));

export function ReceiptSourceHosts() {
  return <>{MOUNTED.map(({ id, Host }) => <Host key={id} />)}</>;
}
