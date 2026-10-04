import { AsyncLocalStorage } from 'async_hooks';
import type { Conn, Net, Peer } from '@/sharing/carriers/wifi/net';

/** Per-phone secret store for phones that run at once in one process (the secure-store mock reads `secrets.getStore()`). */
export const secrets = new AsyncLocalStorage<Map<string, string>>();

export interface End extends Conn { inbox: Uint8Array[]; peer: End; closed: boolean; bytesIn: number; wake?: () => void }

function pair(): [End, End] {
  const mk = (): End => {
    const e: End = {
      inbox: [], closed: false, bytesIn: 0, peer: null as never,
      async send(bytes) { if (e.closed || e.peer.closed) throw new Error('closed'); e.peer.inbox.push(bytes.slice()); e.peer.bytesIn += bytes.length; e.peer.wake?.(); },
      receive(max = 256) {
        return new Promise((res) => {
          const take = () => {
            e.wake = undefined;
            const m = e.inbox.shift();
            if (m) return res(m.length > max ? (e.close(), null) : m);
            if (e.closed || e.peer.closed) return res(null);
            e.wake = take;
          };
          take();
        });
      },
      close() { e.closed = true; e.wake?.(); e.peer.wake?.(); },
    };
    return e;
  };
  const a = mk(), b = mk();
  a.peer = b; b.peer = a;
  return [a, b];
}

/** An in-memory Wi-Fi: services, listeners and connections, with no sockets. */
export class FakeLan {
  services: { name: string; host: string; port: number; txt: Record<string, string> }[] = [];
  listeners = new Map<string, (c: Conn) => void>();
  browsers = new Set<(p: Peer) => void>();
  private nextPort = 40000;
  private hosts = new Map<object, string>();
  private hostOf = (k: object) => this.hosts.get(k) ?? this.hosts.set(k, `10.0.0.${this.hosts.size + 2}`).get(k)!;

  /** A phone's view of the LAN; its callbacks run with that phone's secrets. */
  net(owner: { store: Map<string, string> }): Net {
    const run = <T,>(fn: () => T): T => secrets.run(owner.store, fn);
    const host = this.hostOf(owner);
    return {
      advertise: (s) => {
        const e = { name: s.name, host, port: s.port, txt: s.txt };
        this.services.push(e);
        for (const b of this.browsers) b({ id: e.name, host, port: e.port, txt: e.txt });
        return { stop: () => { this.services = this.services.filter((x) => x !== e); } };
      },
      browse: (onPeer) => {
        const fn = (p: Peer) => run(() => onPeer(p));
        this.browsers.add(fn);
        for (const s of this.services) fn({ id: s.name, host: s.host, port: s.port, txt: s.txt });
        return { stop: () => { this.browsers.delete(fn); } };
      },
      listen: async (onConn) => {
        const port = ++this.nextPort, key = `${host}:${port}`;
        this.listeners.set(key, (c) => run(() => onConn(c)));
        return { port, stop: () => { this.listeners.delete(key); } };
      },
      connect: async (h, p) => this.rawConnect(h, p, host),
    };
  }

  /** A client with no phone behind it (a stranger on the Wi-Fi). */
  rawConnect(host: string, port: number, from = '10.0.9.1'): End {
    const l = this.listeners.get(`${host}:${port}`);
    if (!l) throw new Error('refused');
    const [client, server] = pair();
    server.remote = from;
    l(server);
    return client;
  }

  /** A listener with no phone behind it: records every frame it is sent and answers with `reply(frameNumber)` (null: stays silent). */
  stranger(txtHash: string, reply: (n: number) => Uint8Array | null = () => null) {
    const got: Uint8Array[] = [];
    const port = ++this.nextPort, host = '10.0.9.9';
    this.listeners.set(`${host}:${port}`, (c) => {
      void (async () => {
        for (let m = await c.receive(1 << 20); m; m = await c.receive(1 << 20)) {
          got.push(m);
          const r = reply(got.length);
          if (r) await c.send(r);
        }
      })();
    });
    const svc = { name: 'stranger', host, port, txt: { h: txtHash } };
    this.services.push(svc);
    for (const b of this.browsers) b({ id: svc.name, host, port, txt: svc.txt });
    return { got, sawFields: () => Object.keys(svc.txt) };
  }
}
