import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { FieldShell, TextField } from '../primitives/Field';
import { AmountInput } from '../AmountInput';
import { MoneyText } from '../MoneyText';
import { Button } from '../Button';
import { KvRow } from '../KvRow';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { getClock, useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { useBalance } from '@/hooks/useBalance';
import { thenBalance } from '@/hooks/useBalanceLine';
import { useSettleByHand } from '@/hooks/useSharingSplit';
import { log } from '@/lib/log';
import { prefillAmount, sourceCents } from '@/lib/money';
import { clipboard } from '@/platform/registry';
import { validDay } from '@/sharing/adapters/split';
import { rowsAfter } from '@/sharing/settle';
import { t, trStored } from '@/i18n';
import { askToMarkSettled, owesYouAmount, youOweAmount } from '@/i18n/compose';

// prototype/parts/areas/plan-sheets.html Sheet/ShareSettle and Sheet/ShareSettle-Owe (kompas-ui-spec.md §5.56). The member who RECEIVED the money writes the transfer down (ruling 8):
// any amount and its day, and the sheet says what the balance becomes. The member who owes sees what to transfer and "Ask <name> to mark it settled" and records nothing. A payment that
// the bank shows is a question on Plan → Shared and never comes here. The demo's bare frames are Sara, € 86,40 and 16 Sep, and € 80 of it paid.
export interface SettleProps { memberId?: string; name?: string; cents?: number }
const DEMO_PAID = 8000;

export function ShareSettle(p: SettleProps) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const today = amsterdamDay(useClock());
  const { closeSheet, showToast } = useOverlay();
  const { data: view } = useBalance();
  const settle = useSettleByHand();
  const memberId = p.memberId ?? 'sara', name = trStored(p.name ?? 'Sara', lang);
  // What is owed stands as it is now: a sync that records something while the sheet is open is seen.
  const owed = view?.rows.find((r) => r.memberId === memberId)?.cents ?? p.cents ?? 0;
  const [amount, setAmount] = useState<number | null>(demo && p.cents == null ? DEMO_PAID : (p.cents ?? 0));
  const [date, setDate] = useState(demo ? '2026-09-16' : today);
  const [busy, setBusy] = useState(false);
  const since = useRef(getClock()().toISOString()).current;
  const sent = useRef(false); // a second tap before the sheet re-renders must not record twice (state is stale until then)
  const valid = amount != null && amount > 0 && validDay(date, today) && (demo || date <= today); // the demo's frame is dated after its own clock
  const then = view && amount ? thenBalance({ rows: rowsAfter(view, memberId, amount) }, lang) : null;

  async function onRecord() {
    if (sent.current || !valid) return;
    sent.current = true;
    setBusy(true);
    try {
      const { said, again } = await settle({ memberId, amountCents: amount!, day: date, owedCents: owed, since });
      if (!again) closeSheet();
      showToast(said);
    } catch (e) {
      log.warn('share: settle failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(t('couldn-t-save-try-again', lang));
    } finally {
      sent.current = false;
      setBusy(false);
    }
  }
  useSheetSticky(<Button label={t('record-transfer', lang)} variant="primary" disabled={!valid || busy} onPress={() => { void onRecord(); }} />);

  return (
    <>
      <Txt style="title">{t('settle-up', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{(owed < 0 ? youOweAmount : owesYouAmount)(name, sourceCents(Math.abs(owed)), lang)}</Txt>
      <FieldShell label={t('amount-received', lang)}>
        <AmountInput valueCents={amount} onChange={(c) => setAmount(c)} label={t('amount-received', lang)} />
        {(amount == null || amount <= 0) && <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{t('enter-an-amount', lang)}</Txt>}
      </FieldShell>
      <TextField label={t('date', lang)} value={date} onChangeText={setDate} ltr />
      {then && <Txt weight="500" testID="balance-after" textStyle={{ marginTop: 16, marginHorizontal: 4 }}>{then}</Txt>}
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: then ? 4 : 12, marginHorizontal: 4 }}>{t('kompas-records-the-transfer-and-matches-it-with-', lang)}</Txt>
    </>
  );
}

export function ShareSettleOwe(p: SettleProps) {
  const lang = useSession((s) => s.lang);
  const { color, radius } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const { data: view } = useBalance();
  const now = view?.rows.find((r) => r.memberId === p.memberId)?.cents ?? 0;
  const name = p.name ?? 'Sara', owed = now < 0 ? -now : p.cents ?? 8640;
  // As the bank's own field takes it: a Dutch bank app reads "86,40" and may read "86.40" as another amount, whatever language Kompas is in.
  const copy = () => void clipboard().setText(prefillAmount(owed, { lang: 'nl', digits: 'latn' })).then(() => showToast(t('amount-copied', lang))).catch(() => showToast(t('couldn-t-save-try-again', lang)));
  useSheetSticky(
    <>
      <Button label={t('copy-amount', lang)} variant="primary" icon="copy" onPress={copy} />
      <Button label={t('close', lang)} variant="secondary" style={{ marginTop: 8 }} onPress={closeSheet} />
    </>,
  );
  return (
    <>
      <Txt style="title">{t('settle-up', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{youOweAmount(trStored(name, lang), sourceCents(owed), lang)}</Txt>
      <View style={{ marginTop: 16, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: color.paper, borderRadius: radius.card }}>
        <KvRow k={t('amount-to-transfer', lang)} v={<MoneyText cents={owed} size="m" />} />
        <KvRow k={t('to', lang)} v={<Txt style="amount">{trStored(name, lang)}</Txt>} />
      </View>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>
        <Txt style="meta" weight="600" color={color.ink}>{askToMarkSettled(name, lang)}</Txt> {t('only-the-person-who-received-the-money-records-i', lang)}
      </Txt>
    </>
  );
}
