import { SourceUnavailable } from '../../source';
// The API behind the hidden jumbo.com WebView (Host.tsx): one request at a time, run by the
// site's own page so Akamai sees a real browser. Never reads document.cookie; bodies are never logged.
export class BridgeUnavailable extends SourceUnavailable {}

export type BridgeReply = { status: number; body: string };
export type BridgeHandle = { run(js: string): void };

const TIMEOUT_MS = 20000;
export const HOME_URL = 'https://www.jumbo.com/';
const LOGOUT_URL = 'https://www.jumbo.com/api/auth/logout';

// The hidden WebView loads jumbo.com only once someone needs it (review S3): the owner signed in before (the marker),
// a login just finished, or a bridge call came in. Until then Host renders nothing and no request goes to Jumbo.
let wanted = false;
const watchers = new Set<() => void>();
export const bridgeDemand = {
  want() { if (!wanted) { wanted = true; watchers.forEach((w) => w()); } },
  isWanted: () => wanted,
  subscribe(w: () => void) { watchers.add(w); return () => { watchers.delete(w); }; },
};

let handle: BridgeHandle | null = null;
let ready = false;
let nextId = 1;
const waiting = new Map<number, (r: BridgeReply) => void>();
let loadWaiter: (() => void) | null = null;
let chain: Promise<unknown> = Promise.resolve();

// Serialises tasks; a failed task never blocks the next one.
function queued<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task);
  chain = run.catch(() => undefined);
  return run;
}

function live(): BridgeHandle {
  bridgeDemand.want();
  if (!handle || !ready) throw new BridgeUnavailable('jumbo bridge unavailable');
  return handle;
}

// Called by the component only.
export const bridgeRegistry = {
  attach(h: BridgeHandle) { handle = h; ready = false; },
  detach() { handle = null; ready = false; waiting.clear(); },
  loadEnd() { ready = true; const w = loadWaiter; loadWaiter = null; w?.(); },
  message(data: string) {
    let m: unknown;
    try { m = JSON.parse(data); } catch { return; }
    if (typeof m !== 'object' || m === null || Array.isArray(m)) return;
    const { id, status, body } = m as { id?: unknown; status?: unknown; body?: unknown };
    if (typeof id !== 'number' || typeof status !== 'number') return;
    const done = waiting.get(id);
    if (!done) return;
    waiting.delete(id);
    done({ status, body: typeof body === 'string' ? body : '' });
  },
};

// Resolves on the page's next load end (rejects on timeout).
function nextLoad(): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { loadWaiter = null; reject(new Error('jumbo bridge timeout')); }, TIMEOUT_MS);
    loadWaiter = () => { clearTimeout(timer); resolve(); };
  });
}

// Sends the page to a URL and waits for it to load; relative request paths only work on www.jumbo.com.
function goTo(h: BridgeHandle, url: string): Promise<void> {
  const loaded = nextLoad();
  h.run(`window.location.href = ${JSON.stringify(url)}; true;`);
  return loaded;
}

// One request on the current page. Status -1 = the page is not on www.jumbo.com (nothing was fetched).
function attempt(h: BridgeHandle, path: string, headers: Record<string, string>): Promise<BridgeReply> {
  return new Promise<BridgeReply>((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error('jumbo bridge timeout')); }, TIMEOUT_MS);
    waiting.set(id, (r) => { clearTimeout(timer); resolve(r); });
    h.run(
      `(function () { const id = ${id};` +
      ' function post(s, b) { window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, status: s, body: b })); }' +
      ` if (location.origin !== 'https://www.jumbo.com') { post(-1, ''); return; }` +
      ` fetch(${JSON.stringify(path)}, { credentials:'include', headers: ${JSON.stringify(headers)} })` +
      '.then(function (r) { return r.text().then(function (b) { post(r.status, b); }); })' +
      `.catch(function () { post(0, ''); }); })(); true;`,
    );
  });
}

export const jumboBridge = {
  get(path: string, headers: Record<string, string>): Promise<BridgeReply> {
    return queued(async () => {
      let r = await attempt(live(), path, headers);
      if (r.status === -1) {
        await goTo(live(), HOME_URL);
        r = await attempt(live(), path, headers);
        if (r.status === -1) throw new BridgeUnavailable('jumbo bridge off jumbo.com');
      }
      return r;
    });
  },

  // No cookie-manager dependency: the site's own logout endpoint clears its cookies (it may bounce through
  // another host), so afterwards the page goes home and this resolves only once www.jumbo.com has loaded.
  clearSession(): Promise<void> {
    return queued(async () => {
      await goTo(live(), LOGOUT_URL);
      await goTo(live(), HOME_URL);
    });
  },
};
