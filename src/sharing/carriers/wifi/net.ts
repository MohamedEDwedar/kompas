/** The network layer the Wi-Fi carrier runs on; native.ts implements it with react-native-zeroconf and react-native-tcp-socket, tests fake it. */
export interface Conn {
  send(bytes: Uint8Array): Promise<void>;
  /** The next whole message; null when the peer closed, the connection timed out or the message is longer than `max` (which closes it). */
  receive(max?: number): Promise<Uint8Array | null>;
  close(): void;
}
export interface Peer { id: string; host: string; port: number; txt: { h?: string } }
export interface Net {
  /** `name` is this phone's instance id (so browse can skip itself); `txt.h` is the only thing advertised. */
  advertise(service: { type: '_kompas._tcp'; name: string; port: number; txt: { h: string } }): { stop(): void };
  browse(onPeer: (p: Peer) => void): { stop(): void };
  listen(onConn: (c: Conn) => void): Promise<{ port: number; stop(): void }>;
  connect(host: string, port: number): Promise<Conn>;
}
