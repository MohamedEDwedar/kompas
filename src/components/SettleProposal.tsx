import { AskCard } from './AskCard';
import { thenBalance } from '@/hooks/useBalanceLine';
import { useSession } from '@/state/session';
import { rowsAfter, type BalanceView, type Proposal } from '@/sharing/settle';
import { cameInOwed, creditCameIn, isThisFrom, notFromMember, payerAnd } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { sourceCents } from '@/lib/money';
import { t, trStored } from '@/i18n';

// prototype/parts/7b-extra-js.html SettleProposal (Clarity C8): money came in that may settle up. What is owed exactly asks whose it is; another amount from an account that is known asks
// what it is for, and says what the balance becomes. Yes records it as it came in (G-6). With two members it can be from, both are named.
export function SettleProposal({ p, view, marginTop, onYes, onNo }: { p: Proposal; view: BalanceView; marginTop: number; onYes: (memberId: string) => void; onNo: () => void }) {
  const lang = useSession((s) => s.lang);
  const nameOf = (id: string) => trStored(view.members.find((m) => m.id === id)?.name ?? '', lang);
  const owed = view.rows.find((r) => r.memberId === p.memberId)?.cents ?? 0;
  const name = nameOf(p.memberId), exact = p.amountCents === owed;
  const from = (question: string) => payerAnd(p.from, question);
  const yes = { label: t('yes', lang), onPress: () => onYes(p.memberId) };
  if (!exact) {
    return (
      <AskCard
        testID="settle-proposal" marginTop={marginTop} title={cameInOwed(sourceCents(p.amountCents), name, sourceCents(owed), lang)}
        lines={[thenBalance({ rows: rowsAfter(view, p.memberId, p.amountCents) }, lang)!, from(t('is-this-to-settle-up', lang))]}
        answers={[yes, { label: t('no', lang), onPress: onNo }]}
      />
    );
  }
  const title = creditCameIn(sourceCents(p.amountCents), formatDay(p.day, 'en'), lang);
  if (p.or) {
    const or = p.or;
    return (
      <AskCard
        testID="settle-proposal" marginTop={marginTop} title={title} lines={[from(isThisFrom(name, nameOf(or), lang))]}
        answers={[{ label: name, onPress: () => onYes(p.memberId) }, { label: nameOf(or), onPress: () => onYes(or) }]} third={{ label: t('neither', lang), onPress: onNo }}
      />
    );
  }
  return (
    <AskCard
      testID="settle-proposal" marginTop={marginTop} title={title} lines={[from(isThisFrom(name, undefined, lang))]}
      answers={[yes, { label: notFromMember(name, lang), onPress: onNo }]} note={p.keeps && t('next-time-kompas-records-the-right-amount-from-t', lang)}
    />
  );
}
