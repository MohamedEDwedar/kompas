import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Press } from '../primitives/Pressable';
import { Icon } from '../Icon';
import { Button } from '../Button';
import { MoneyText } from '../MoneyText';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useUnlinkedReceipts } from '@/hooks/useUnlinkedReceipts';
import { t } from '@/i18n';
import { receiptItems, receiptSource, receiptsNear } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { useActionToast } from '@/hooks/useActionToast';
import { useLinkReceipt } from '@/hooks/useReceiptWrites';
import { log } from '@/lib/log';

// A receipt's source enum -> the Dutch word for the row subtitle ("23 aug · foto" / "26 aug · Lidl
// Plus", prototype/parts/5b-extra-sheets.html:22-23) — the two the demo actually seeds; ah/jumbo fall
// back to their own name (never wired up in the design, so there's no dictionary string to reuse).
const SOURCE_WORD: Record<string, string> = { photo: 'foto', lidl: 'Lidl Plus', ah: 'AH', jumbo: 'Jumbo' };

// prototype/parts/5b-extra-sheets.html:16-27 Sheet/LinkReceipt: unlinked receipts near a transaction's
// date. aroundDateNl/days default to the demo's own values (± 3 days around 24 Aug, the Huur commitment's
// "Koppel bon" button) since the visual gate opens this sheet with no transaction context — in demo only:
// outside demo, without the transaction's own date the "near" line is left out.
// Outside demo, opened from a transaction (Phase 4): the unlinked receipts within ±days of its date, and a
// tap links that receipt to it.
export function LinkReceipt({ aroundDateNl: aroundProp, days = 3, transactionId, aroundDate }: { aroundDateNl?: string; days?: number; transactionId?: number; aroundDate?: string }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const aroundDateNl = aroundProp ?? (demo ? '24 aug' : null);
  const { color } = useTheme();
  const { closeSheet, showToast: toast } = useOverlay();
  // Demo (and the bare sheet): the prototype's toast; from a real transaction the link is stored first.
  const showToast = useActionToast();
  const real = !demo && transactionId != null;
  const link = useLinkReceipt();
  const { data: receipts } = useUnlinkedReceipts(real ? aroundDate : undefined, days);

  async function onPick(receiptId: number) {
    closeSheet();
    if (!real) return showToast(t('bon-gekoppeld', lang));
    try {
      await link.mutateAsync({ receiptId, transactionId: transactionId! });
      toast(t('bon-gekoppeld', lang));
    } catch (e) {
      log.error('receipt.link failed', String(e));
      toast(t('opslaan-mislukt-probeer-het-opnieuw', lang));
    }
  }

  return (
    <>
      <Txt style="title">{t('koppel-bon', lang)}</Txt>
      {aroundDateNl && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{receiptsNear(days, aroundDateNl, lang)}</Txt>}
      <View style={{ marginTop: 12 }}>
        {(receipts ?? []).map((r, i) => (
          <Press
            key={r.id}
            onPress={() => { void onPick(r.id); }}
            style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8 }, i > 0 ? { borderTopWidth: 1, borderTopColor: color.rule } : undefined]}
          >
            <Icon name="receipt" color={color['ink-2']} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt weight="500" numberOfLines={1}>{receiptItems(r.merchant, r.itemCount, lang)}</Txt>
              <Txt style="meta" color={color['ink-2']}>{receiptSource(formatDay(r.purchasedAt.slice(0, 10), 'nl'), SOURCE_WORD[r.source] ?? r.source, lang)}</Txt>
            </View>
            <MoneyText cents={r.totalCents} size="m" />
          </Press>
        ))}
      </View>
      <View style={{ alignItems: 'center', gap: 8, paddingTop: 20 }}>
        <Txt style="meta" color={color['ink-2']}>{t('geen-passende-bon-scan-hem-nu', lang)}</Txt>
        <Button label={t('scan-bon', lang)} variant="secondary" autoWidth style={{ minWidth: 200 }} onPress={() => { closeSheet(); router.push('/scan'); }} />
      </View>
    </>
  );
}
