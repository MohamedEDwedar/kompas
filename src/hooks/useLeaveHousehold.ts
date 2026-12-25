import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { youLeft } from '@/i18n/compose';
import { t } from '@/i18n';
import { log } from '@/lib/log';
import { balanceSentences } from './useBalanceLine';
import { useSharing } from './useSharing';
import { useBalance } from './useSharingSplit';

/** Leaving the household, asked in one way from every place that needs it: the dialog starts with what is owed, because that is gone from this phone afterwards. */
export function useLeaveHousehold() {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { openDialog, closeDialog, openSheet, showToast } = useOverlay();
  const { model, leave } = useSharing();
  const { data: balance } = useBalance();
  const household = model?.household ?? null;

  /** `then` runs once this phone is out. Over the share file the Send sheet takes over and leaves after its export: then nothing follows. */
  function ask(then?: () => void) {
    if (!household) return;
    const lead = balanceSentences(balance, lang).join('\n');
    openDialog('share-leave', {
      title: t('leave-household-2', lang),
      ...(lead && { lead }),
      body: t('what-you-owe-each-other-is-then-no-longer-on-thi', lang),
      actions: [
        { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
        {
          label: t('leave', lang), variant: 'danger',
          onPress: async () => {
            closeDialog();
            try {
              if (!demo && (await leave.mutateAsync()) === 'send') return openSheet('share-send', { leaving: household.name });
              showToast(youLeft(household.name, lang));
              then?.();
            } catch (e) {
              log.warn('share: leave failed', { error: e instanceof Error ? e.name : 'error' });
              showToast(t('couldn-t-save-try-again', lang));
            }
          },
        },
      ],
    });
  }

  /** The other members' names; null without a household. */
  return { others: household ? model!.members.filter((m) => !m.isMe).map((m) => m.name) : null, ask };
}
