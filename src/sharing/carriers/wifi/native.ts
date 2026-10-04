import { isLanAddress, type Conn, type Net, type Peer } from './net';

// The only file that names react-native-zeroconf and react-native-tcp-socket (AGENTS §6); native.web.ts is the web build's stub.
// tcp-socket mixes `export default` with `module.exports`, so under Metro `require` has no `.default`: take `m.default ?? m`.
const load = (): { Zeroconf: any; TcpSocket: any } => {
  const z = require('react-native-zeroconf');
  const t = require('react-native-tcp-socket');
  return { Zeroconf: z.default ?? z, TcpSocket: t.default ?? t };
};

/** The most a connection buffers before the consumer reads (a frame is at most this, and frames waiting count together). */
const HARD_MAX = 2 * 1024 * 1024;
const PRE_AUTH = 256;

interface SocketLike {
  on(ev: string, fn: (...a: any[]) => void): unknown;
  write(data: Uint8Array, enc: undefined, cb: (err?: Error) => void): unknown;
  destroy(): unknown;
  remoteAddress?: string;
}

/**
 * Message framing over a TCP socket: a 4-byte big-endian length, then the bytes. `receive(max)` returns the next whole message; a
 * frame longer than `max` (or than what is still allowed for a frame nobody asked for yet: 256 until the first `receive` raises it)
 * closes the connection. Frames that queue up behind an unread one are checked when read, and everything buffered is capped.
 */
export function socketConn(sock: SocketLike): Conn {
  const chunks: Uint8Array[] = []; // received bytes not yet framed; taking a frame copies only that frame
  let have = 0;
  const queue: Uint8Array[] = [];
  let queued = 0;
  let closed = false;
  let limit = PRE_AUTH;
  let waiter: ((m: Uint8Array | null) => void) | null = null;
  const close = () => {
    if (closed) return;
    closed = true;
    try { sock.destroy(); } catch { /* already gone */ }
    waiter?.(null);
    waiter = null;
  };
  const byteAt = (i: number) => { for (const c of chunks) { if (i < c.length) return c[i]; i -= c.length; } return 0; };
  const lenAt = () => ((byteAt(0) << 24) | (byteAt(1) << 16) | (byteAt(2) << 8) | byteAt(3)) >>> 0;
  const take = (n: number): Uint8Array => {
    const out = new Uint8Array(n);
    for (let at = 0; at < n;) {
      const c = chunks[0], k = Math.min(c.length, n - at);
      out.set(c.subarray(0, k), at);
      at += k; have -= k;
      if (k === c.length) chunks.shift(); else chunks[0] = c.subarray(k);
    }
    return out;
  };
  const pump = () => {
    while (have >= 4) {
      const n = lenAt();
      // a frame nobody has asked for yet is held to the current limit only when it is the next one to be read
      if (n > HARD_MAX || (!queue.length && n > limit)) return close();
      if (have < 4 + n) break;
      take(4);
      queue.push(take(n));
      queued += n;
    }
    if (queued + have > HARD_MAX) return close();
    if (waiter && queue.length) { const w = waiter; waiter = null; queued -= queue[0].length; w(queue.shift()!); }
  };
  sock.on('data', (d: Uint8Array) => {
    if (closed) return;
    chunks.push(new Uint8Array(d)); // a copy: the socket may reuse its buffer
    have += d.length;
    pump();
  });
  sock.on('error', close);
  sock.on('close', close);
  return {
    send: (bytes) => new Promise((res, rej) => {
      if (closed) return rej(new Error('closed'));
      const out = new Uint8Array(4 + bytes.length);
      new DataView(out.buffer).setUint32(0, bytes.length);
      out.set(bytes, 4);
      sock.write(out, undefined, (e) => (e ? rej(e) : res()));
    }),
    receive: (max = PRE_AUTH) => new Promise((res) => {
      limit = max;
      const m = queue.shift();
      if (m) { queued -= m.length; return res(m.length > max ? (close(), null) : m); }
      if (closed) return res(null);
      if (have >= 4 && lenAt() > max) { close(); return res(null); }
      waiter = (v) => res(v && v.length > max ? (close(), null) : v);
    }),
    close,
    remote: sock.remoteAddress,
  };
}

const ipv4 = (addresses: string[] | undefined): string | undefined => addresses?.find((a) => isLanAddress(a));

/** The real network: mDNS through react-native-zeroconf, TCP through react-native-tcp-socket. */
export function nativeNet(): Net {
  const { Zeroconf, TcpSocket } = load();
  return {
    advertise(s) {
      const z = new Zeroconf();
      z.on('error', () => undefined);
      z.publishService('kompas', 'tcp', 'local.', s.name, s.port, s.txt);
      return { stop: () => { try { z.unpublishService(s.name); } catch { /* not published */ } } };
    },
    browse(onPeer) {
      const z = new Zeroconf();
      z.on('error', () => undefined);
      z.on('resolved', (r: { name: string; port: number; host?: string; addresses?: string[]; txt?: { h?: string } }) => {
        const host = ipv4(r.addresses);
        if (host) onPeer({ id: r.name, host, port: r.port, txt: { h: r.txt?.h } } satisfies Peer);
      });
      z.scan('kompas', 'tcp', 'local.');
      return { stop: () => { try { z.stop(); z.removeDeviceListeners?.(); } catch { /* already stopped */ } } };
    },
    listen(onConn) {
      return new Promise((res, rej) => {
        const server = TcpSocket.createServer((sock: SocketLike) => onConn(socketConn(sock)));
        server.on('error', rej);
        server.listen({ port: 0, host: '0.0.0.0' }, () => res({ port: server.address().port, stop: () => { try { server.close(); } catch { /* closed */ } } }));
      });
    },
    connect(host, port) {
      return new Promise((res, rej) => {
        const sock = TcpSocket.createConnection({ host, port }, () => res(socketConn(sock)));
        sock.on('error', rej);
      });
    },
  };
}
