import { useRouter } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { MoneyText } from '@/components/MoneyText';
import { Button } from '@/components/Button';
import { List } from '@/components/List';
import { ReceiptItemRow } from '@/components/ReceiptItemRow';
import { NotFound } from '@/components/NotFound';
import { Icon, ICON_SM } from '@/components/Icon';
import { KIND_WORD, KIND_COLOR } from './ReceiptDetail';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useReceipt } from '@/hooks/useReceipt';
import { useClock } from '@/lib/clock';
import { t, tr, trName } from '@/i18n';
import { linkedTo, itemSumOk, itemSumMismatch, tapItemToCorrect, receiptSavedLinked } from '@/i18n/compose';
import { formatDayWithWeekday, relativeDay } from '@/lib/dates';
import { useActionToast } from '@/hooks/useActionToast';
import { useAddItem, useConfirmReceipt } from '@/hooks/useReceiptWrites';
import { log } from '@/lib/log';
import { formatCount } from '@/lib/money';

// prototype/parts/3-scan-plan.html:31-38 Screen/ReceiptReview (task-10-brief.md; Controller ruling #1:
// the real route is /scan/review/<receipt id>, e.g. /scan/review/1 for the demo's linked Lidl receipt —
// not the brief's original stale placeholder). Every item row is shown (unlike ReceiptDetail's 6-row
// cap + "N more"): this screen exists so the owner can review/correct every line before confirming.
export function ReceiptReview({ id }: { id: string }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const toast = useOverlay((s) => s.showToast);
  // The demo's toasts; outside demo (Phase 4) every action below stores its result first.
  const showToast = useActionToast();
  const demo = useSession((s) => s.demo);
  const confirmMut = useConfirmReceipt();
  const addMut = useAddItem();
  const now = useClock();
  const { data: receipt } = useReceipt(Number(id));

  if (receipt === undefined) return null; // still loading
  // An unknown id (a stale link, a deleted receipt): the header stays so there is always a way back, and
  // the body says what happened with one button — the same not-found state as PlanFixedDetail.
  if (receipt === null) {
    return <NotFound testID="screen-scan-review" back={{ label: t('back', lang), onPress: () => router.back() }} icon="receipt" text={t('this-receipt-was-not-found', lang)} action={{ label: t('to-transactions', lang), onPress: () => router.replace('/transactions') }} />;
  }

  // A receipt typed in by hand ("Handmatig invoeren") has no merchant until the owner names it.
  const merchant = receipt.merchant || t('receipt', lang);
  async function onConfirm() {
    if (demo) {
      router.push('/');
      return showToast(receiptSavedLinked(receipt!.merchant, receipt!.totalCents, lang));
    }
    try {
      await confirmMut.mutateAsync(receipt!.id);
      router.push('/');
      toast(receipt!.transactionId != null ? receiptSavedLinked(merchant, receipt!.totalCents, lang) : t('receipt-saved', lang));
    } catch (e) {
      log.error('receipt.confirm failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }
  async function onAddItem() {
    if (demo) return showToast(t('item-added', lang));
    try {
      const itemId = await addMut.mutateAsync(receipt!.id);
      openSheet('item-edit', { itemId, receiptId: receipt!.id, name: '', priceCents: 0 });
    } catch (e) {
      log.error('receipt.addItem failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  const sumCents = receipt.items.reduce((s, i) => s + i.priceCents, 0);
  const sumOk = sumCents === receipt.totalCents;
  const day = relativeDay(receipt.purchasedAt.slice(0, 10), now, 'en');

  return (
    <View testID="screen-scan-review" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('back', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, minHeight: 32 }}>
          {/* §5.35: the store title is a button with a chevron → Sheet/ReceiptStore (name and town). */}
          <Press
            onPress={() => openSheet('receipt-store', demo ? {} : { receiptId: receipt.id, merchant: receipt.merchant, store: receipt.store })}
            accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}
          >
            <Txt weight="500">{receipt.store ? `${merchant}, ${receipt.store}` : merchant}</Txt>
            <Icon name="chev-d" size={18} color={color['ink-2']} />
          </Press>
          <Txt style="meta" color={color['ink-2']}>{formatDayWithWeekday(receipt.purchasedAt.slice(0, 10), lang)}</Txt>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <MoneyText cents={receipt.totalCents} size="l" color={color.ink} />
          {/* prototype/parts/3-scan-plan.html:38 has this label lowercase ("totaal"), unlike
              ReceiptDetail's capitalised "Totaal" row — a distinct dictionary id (i18n/nl.json's
              "totaal-2"), not a styling choice. */}
          <Txt style="meta" color={color['ink-2']}>{t('total-2', lang)}</Txt>
        </View>

        {receipt.transactionId != null && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
            <Txt style="meta" color={color['ink-2']}>{linkedTo(merchant, receipt.totalCents, day, lang)}</Txt>
            <Icon name="check" size={ICON_SM} color={color.fine} />
          </View>
        )}

        {/* Default List, not autoHeight: every prototype `.item-row` here is 48px with its 1px separator
            inside (min-height under border-box; all 11 measured 48px in the built prototype). */}
        <View style={{ marginTop: 24 }}>
          <List>
            {receipt.items.map((item, i) => (
              <ReceiptItemRow
                key={`${item.name}-${i}`}
                name={trName(item.name, lang)}
                qty={item.qty > 1 ? `${formatCount(item.qty, { lang })}×` : undefined}
                kind={item.discount ? undefined : tr(KIND_WORD[item.kind ?? 'other'] ?? 'non-food', lang)}
                kindKey={item.discount ? undefined : KIND_COLOR[item.kind ?? 'other']}
                priceCents={item.priceCents}
                discount={item.discount}
                discountLabel={item.discount ? tr('discount', lang) : undefined}
                onPress={() => openSheet('item-edit', demo ? { name: trName(item.name, lang), priceCents: item.priceCents } : { itemId: item.id, receiptId: receipt.id, name: item.name, priceCents: item.priceCents, product: item.canonicalName ?? undefined, subcategoryId: item.subcategoryId ?? undefined })}
              />
            ))}
          </List>
        </View>

        {/* prototype/parts/3-scan-plan.html:41 `<button class="link body">`: the shared `.link` class
            (also SectionHeader's own link), not `.btn.text` — no fixed 48px button box, just inline
            16/24 brand text, so this doesn't route through Button (which always gives text-variant a
            full button height, correctly, for every one of its OTHER `.btn.text` callers). */}
        <Press
          onPress={() => { void onAddItem(); }}
          style={{ marginTop: 12, alignSelf: 'flex-start' }}
        >
          <Txt weight="500" color={color.brand} textStyle={{ fontSize: 16, lineHeight: 24 }}>{t('add-item', lang)}</Txt>
        </Press>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 20 }}>
          <Txt style="meta" color={sumOk ? color.fine : color.tight}>
            {sumOk ? itemSumOk(receipt.totalCents, lang) : itemSumMismatch(sumCents, receipt.totalCents, lang)}
          </Txt>
          {!sumOk && <Txt style="meta" color={color['ink-2']}> {tapItemToCorrect(lang)}</Txt>}
        </View>

        <Button
          label={t('confirm', lang)}
          variant="primary"
          style={{ marginTop: 20 }}
          onPress={() => { void onConfirm(); }}
        />
      </ScrollView>
    </View>
  );
}
