import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { t } from '@/i18n';
import { linkPayment, notASettlement, settlingOf, undoSettlement, type Settling } from '@/sharing/settleUp';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';
import { useAnswer } from './useAnswer';

const NONE: Settling = { settled: null, offers: [] };
/** The payment of the demo's settle-up (?state=settled): Mohamed paid Sara. */
const DEMO: Settling = { settled: { shareId: 's1', name: 'Sara', received: false }, offers: [] };

/** What a payment has to do with settling up: it stands for one, or it is a debit that can have paid one of mine that still looks for its row. */
export function useSettling(transactionId: number | undefined) {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const lang = useSession((s) => s.lang);
  const showToast = useOverlay((s) => s.showToast);
  const write = useAnswer();
  const saved = () => t('saved', lang);
  const { data } = useQuery({
    queryKey: [qk.sharingSplit, 'payment', demo, state, transactionId], enabled: transactionId != null,
    queryFn: async (): Promise<Settling> => (demo ? (state === 'settled' ? DEMO : NONE) : settlingOf(getDb(), transactionId!)),
  });
  const { settled, offers } = data ?? NONE;
  return {
    settled, offers,
    /** "Not from Sara" on money that came in: the settle-up goes, and what is owed is said. "Not this one" on what I paid: it counts as spending again, and the settle-up looks for another row. */
    takeBack: () => {
      if (!settled) return;
      if (demo) return showToast(saved());
      void write(async (db, now) => { if (settled.received) await undoSettlement(db, settled.shareId, now); else { await notASettlement(db, transactionId!); return saved(); } });
    },
    mark: (shareId: string) => void write(async (db) => ((await linkPayment(db, shareId, transactionId!)) ? saved() : t('couldn-t-save-try-again', lang))),
  };
}
