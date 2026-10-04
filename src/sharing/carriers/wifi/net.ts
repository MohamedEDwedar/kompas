/** The network layer the Wi-Fi carrier runs on; native.ts implements it with react-native-zeroconf and react-native-tcp-socket, tests fake it. */
export interface Conn {
  send(bytes: Uint8Array): Promise<void>;
  /** The next whole message; null when the peer closed, the connection timed out or the message is longer than `max` (which closes it). */
  receive(max?: number): Promise<Uint8Array | null>;
  close(): void;
  /** The other end's address, when the network layer knows it (an accepted connection). */
  remote?: string;
}
export interface Peer { id: string; host: string; port: number; txt: { h?: string } }
export interface Net {
  /** `name` is this phone's instance id (so browse can skip itself); `txt.h` is the only thing advertised. */
  advertise(service: { type: '_kompas._tcp'; name: string; port: number; txt: { h: string } }): { stop(): void };
  browse(onPeer: (p: Peer) => void): { stop(): void };
  listen(onConn: (c: Conn) => void): Promise<{ port: number; stop(): void }>;
  connect(host: string, port: number): Promise<Conn>;
}

/** RFC 1918 (10/8, 172.16/12, 192.168/16) or link-local (169.254/16): the only addresses a nearby peer may have. */
export function isLanAddress(host: string): boolean {
  const o = host.split('.').map(Number);
  if (o.length !== 4 || o.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  return o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 192 && o[1] === 168) || (o[0] === 169 && o[1] === 254);
}
