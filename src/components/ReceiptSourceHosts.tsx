import { descriptors } from '@/integrations/receipts/registry';

// Mounts, once at the app root, the UI host of every enabled receipt source that has one (a source's own
// component renders nothing where it cannot run, e.g. on web).
export function ReceiptSourceHosts() {
  return <>{descriptors().filter((d) => d.host).map((d) => { const Host = d.host!; return <Host key={d.id} />; })}</>;
}
