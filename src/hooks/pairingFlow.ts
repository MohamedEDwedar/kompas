import * as DocumentPicker from 'expo-document-picker';
import type { QueryClient } from '@tanstack/react-query';
import type { useRouter } from 'expo-router';
import { getDb } from '@/data/db';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { useOverlay } from '@/state/overlay';
import { usePairing } from '@/state/pairing';
import type { Lang } from '@/state/session';
import { joinFromQr, QrExpired } from '@/sharing/household';
import { openIncoming, registry, type Incoming } from '@/sharing/carriers/registry';
import { invalidate } from './queryKeys';
import { loadSharing } from './useSharing';
import { t, tr } from '@/i18n';

type Router = Pick<ReturnType<typeof useRouter>, 'replace'>;
// A file of changes goes to the import sheet in openShareFile (it needs the uri); handleIncoming sees every other kind.
type Opened = Incoming | { error: 'other-household' | 'unreadable' };
type Handled = Exclude<Opened, { kind: 'changes' }>;

/**
 * A scanned or opened invite starts the join: this phone makes its member key, queues its reply and shows the six digits.
 * The one place a scan and an invite file both go through. Returns the toast text on failure, null on success.
 */
export async function startJoin(payload: string, lang: Lang): Promise<string | null> {
  try {
    const carrier = registry.defaultCarrier();
    if (!carrier) return t('not-available-yet', lang);
    const r = await joinFromQr(getDb(), payload, '', carrier, getClock()());
    usePairing.getState().set({ role: 'joiner', code: r.code });
    return null;
  } catch (e) {
    if (e instanceof QrExpired) return t('this-invite-expired', lang);
    if (e instanceof Error && e.message === 'share: already in a household') return tr('You are already in a household.', lang);
    if (e instanceof Error && e.message === 'share: not a Kompas invite') return tr("This isn't a Kompas invite.", lang);
    log.warn('share: join failed', { error: e instanceof Error ? e.name : 'error' });
    return t('no-connection-try-again', lang);
  }
}

/** The joiner is in: refresh the household, go to Sharing, and open the member sheet on their own row to set the name. */
export async function completeJoin(router: Router, client?: Pick<QueryClient, 'invalidateQueries'>): Promise<void> {
  usePairing.getState().set(null);
  if (client) await invalidate(client, 'sharingEdit');
  const me = (await loadSharing(getDb())).members.find((m) => m.isMe);
  router.replace('/settings/sharing');
  // The invite carried no name for this phone's owner: the member sheet is where they set it.
  if (me) useOverlay.getState().openSheet('share-member', { memberId: me.id, name: me.name, hue: me.color, me: true, seen: null });
}

/** What to do with an opened `.kompas` file, by what it turned out to be (openIncoming). */
export function handleIncoming(r: Handled, router: Router, lang: Lang, client?: Pick<QueryClient, 'invalidateQueries'>): void {
  const { openSheet, showToast } = useOverlay.getState();
  if ('error' in r) return openSheet('share-import-error', { name: '' });
  switch (r.kind) {
    case 'invite':
      void startJoin(r.payload, lang).then((fail) => { if (fail) showToast(fail); else router.replace('/settings/sharing/confirm'); });
      return;
    case 'join-request':
      usePairing.getState().set({ role: 'inviter', code: r.code, pendingId: r.pendingId, name: r.name });
      router.replace('/settings/sharing/confirm');
      return;
    case 'joined':
      void completeJoin(router, client);
      return;
    case 'full':
      return showToast(tr('This household is full.', lang));
    case 'stored':
      return showToast(t('nothing-new', lang));
  }
}

/** Opens the `.kompas` file at `uri` (a copy in the cache) and acts on it. `fileName` names it in the import sheet. */
export async function openShareFile(uri: string, fileName: string, router: Router, lang: Lang, client?: Pick<QueryClient, 'invalidateQueries'>): Promise<void> {
  let r: Opened;
  try {
    r = await openIncoming(getDb(), uri, getClock()());
  } catch (e) {
    log.warn('share: open failed', { error: e instanceof Error ? e.name : 'error' });
    r = { error: 'unreadable' };
  }
  if ('kind' in r && r.kind === 'changes') return useOverlay.getState().openSheet('share-import', { uri, name: r.names[0] ?? '', fileName, size: r.size, rows: r.rows });
  handleIncoming(r, router, lang, client);
}

/** The picker version (Open a share file, the scanner's file button). Does nothing when the picker is cancelled. */
export async function pickShareFile(router: Router, lang: Lang, client?: Pick<QueryClient, 'invalidateQueries'>): Promise<void> {
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (res.canceled || !res.assets.length) return;
  await openShareFile(res.assets[0].uri, res.assets[0].name, router, lang, client);
}
