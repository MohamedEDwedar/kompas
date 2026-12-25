import { AskCard } from './AskCard';
import type { PlannedPayment } from '@/data/repos/settleRows';
import { plannedLine, whoPays } from '@/hooks/plannedLine';
import { useSession } from '@/state/session';
import { countsTwice } from '@/i18n/compose';
import { t } from '@/i18n';

// prototype/parts/7b-extra-js.html PaymentInPlan (Clarity C8, G-4): a payment between members that is in the plan. What a member sends was found as income and counts for nothing until
// the owner chooses; on the payer's phone it is a fixed cost, and it counts there twice.
export function PaymentInPlan({ p, marginTop, onSettles, onKeep }: { p: PlannedPayment; marginTop: number; onSettles: () => void; onKeep: () => void }) {
  const lang = useSession((s) => s.lang);
  return (
    <AskCard
      testID="payment-in-plan" marginTop={marginTop} title={plannedLine(p, lang)}
      lines={[p.kind === 'income' ? t('not-in-left-to-spend-until-you-choose', lang) : countsTwice(whoPays(p), lang)]}
      answers={[{ label: t('it-settles-up', lang), onPress: onSettles }, { label: t('keep', lang), onPress: onKeep }]}
    />
  );
}
