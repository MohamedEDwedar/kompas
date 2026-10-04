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
import { useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { useSharingSplit } from '@/hooks/useSharingSplit';
import { log } from '@/lib/log';
import { validDay } from '@/sharing/adapters/split';
import { t, trStored } from '@/i18n';
import { askToMarkSettled, moreThanOwed, owesYou, youOwe } from '@/i18n/compose';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/ShareSettle and Sheet/ShareSettle-Owe. The member who RECEIVED the money records the
// transfer (ruling 8): amount (default: what is owed, never more) and day. The member who owes only sees what to transfer and "Ask <name> to
// mark it settled" and records nothing. The demo's bare frames are Sara, € 86,40 and 16 Sep.
export interface SettleProps { memberId?: string; name?: string; cents?: number; day?: string; /** A proposed bank credit: recording links it directly. */ transactionId?: number; creditCents?: number }

export const ShareSettleOwe = (p: SettleProps) => <ShareSettle {...p} owe />;

export function ShareSettle({ memberId, name, cents, day, owe, transactionId, creditCents }: SettleProps & { owe?: boolean }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, radius } = useTheme();
  const today = amsterdamDay(useClock());
  const { closeSheet, showToast } = useOverlay();
  const { settle } = useSharingSplit();
  const who = trStored(name ?? 'Sara', lang);
  const owed = Math.abs(cents ?? 8640);
  const [amount, setAmount] = useState<number | null>(creditCents != null ? Math.min(creditCents, owed) : owed);
  const [date, setDate] = useState(day ?? (demo ? '2026-09-16' : today));
  const [busy, setBusy] = useState(false);
  const sent = useRef(false); // a second tap before the sheet re-renders must not record twice (state is stale until then)
  const over = amount != null && amount > owed;
  const valid = amount != null && amount > 0 && amount <= owed && validDay(date, today) && (demo || date <= today); // the demo's frame is dated after its own clock

  async function onRecord() {
    if (sent.current || !valid) return;
    if (demo || !settle || !memberId) { closeSheet(); return showToast(t('transfer-recorded', lang)); }
    sent.current = true;
    setBusy(true);
    try {
      await settle(memberId, amount!, date, transactionId);
      closeSheet();
      showToast(t('transfer-recorded', lang));
    } catch (e) {
      sent.current = false;
      setBusy(false);
      log.warn('share: settle failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(t('couldn-t-save-try-again', lang));
    }
  }
  useSheetSticky(owe
    ? <Button label={t('close', lang)} variant="secondary" onPress={closeSheet} />
    : <Button label={t('record-transfer', lang)} variant="primary" disabled={!valid || busy} onPress={() => { void onRecord(); }} />);

  const meta = { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 } as const;
  if (owe) {
    return (
      <>
        <Txt style="title">{t('settle-up', lang)}</Txt>
        <View style={meta}>
          <Txt style="meta" color={color['ink-2']}>{youOwe(name ?? 'Sara', lang)}</Txt>
          <MoneyText cents={owed} size="meta" color={color['ink-2']} />
        </View>
        <View style={{ marginTop: 16, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: color.paper, borderRadius: radius.card }}>
          <KvRow k={t('amount-to-transfer', lang)} v={<MoneyText cents={owed} size="m" />} />
          <KvRow k={t('to', lang)} v={<Txt style="amount">{who}</Txt>} />
        </View>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>
          <Txt style="meta" weight="600" color={color.ink}>{askToMarkSettled(name ?? 'Sara', lang)}</Txt> {t('only-the-person-who-received-the-money-records-i', lang)}
        </Txt>
      </>
    );
  }
  return (
    <>
      <Txt style="title">{t('settle-up', lang)}</Txt>
      <View style={meta}>
        <Txt style="meta" color={color['ink-2']}>{owesYou(name ?? 'Sara', lang)}</Txt>
        <MoneyText cents={owed} size="meta" color={color['ink-2']} />
      </View>
      <FieldShell label={t('amount-received', lang)}>
        <AmountInput valueCents={amount} onChange={(c) => setAmount(c)} label={t('amount-received', lang)} />
        {(amount == null || amount <= 0) && <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{t('enter-an-amount', lang)}</Txt>}
        {over && <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{moreThanOwed(who, lang)}</Txt>}
      </FieldShell>
      <TextField label={t('date', lang)} value={date} onChangeText={setDate} ltr />
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('kompas-records-the-transfer-and-matches-it-with-', lang)}</Txt>
    </>
  );
}
