import { registry } from './registry';

/** The carriers' screen hosts, mounted once at the app root (like ReceiptSourceHosts): only those of enabled carriers. */
export function CarrierHosts() {
  return <>{registry.hosts().map((Host, i) => <Host key={i} />)}</>;
}
