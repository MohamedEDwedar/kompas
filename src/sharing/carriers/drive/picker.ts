import config from '../../../../config/sharing.json';

// The bridge between the carrier (which asks for a folder) and PickerHost (the WebView that shows the Picker). The host mounts once
// at the app root and subscribes; `requestPick` hands it the page's inputs and resolves with the folder the user picked.
export class PickerCancelled extends Error {}
export type PickRequest = { token: string; apiKey: string; appId: string; done(msg: string | null): void };

let host: ((r: PickRequest) => void) | null = null;
export const subscribePicker = (h: ((r: PickRequest) => void) | null) => { host = h; };

/** The host's message: the picked folder, null for a cancel, undefined for anything else (ignored). */
export function parsePickerMessage(raw: string): { id: string } | null | undefined {
  try {
    const m = JSON.parse(raw) as { action?: string; id?: unknown };
    if (m.action === 'cancel') return null;
    if (m.action === 'picked' && typeof m.id === 'string' && m.id) return { id: m.id };
  } catch { /* not ours */ }
  return undefined;
}

export function requestPick(token: string): Promise<{ id: string }> {
  const c = (config.carriers as { id: string; apiKey?: string; appId?: string }[]).find((x) => x.id === 'drive');
  return new Promise((resolve, reject) => {
    if (!host) return reject(new Error('picker host not mounted'));
    host({
      token, apiKey: c?.apiKey ?? '', appId: c?.appId ?? '',
      done: (raw) => {
        const r = raw === null ? null : parsePickerMessage(raw);
        if (r === undefined) return;
        r ? resolve(r) : reject(new PickerCancelled());
      },
    });
  });
}
