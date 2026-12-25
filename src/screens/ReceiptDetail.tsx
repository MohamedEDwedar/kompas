import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useState } from 'react';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { MoneyText } from '@/components/MoneyText';
import { SectionHeader } from '@/components/SectionHeader';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/ListRow';
import { RowChevron } from '@/components/Icon';
import { List } from '@/components/List';
import { ReceiptItemRow } from '@/components/ReceiptItemRow';
import { OriginalToggle } from '@/components/OriginalToggle';
import { TranslatedBy } from '@/components/TranslatedBy';
import { NotFound } from '@/components/NotFound';
import { useTheme } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useReceipt } from '@/hooks/useReceipt';
import { useAddItem, useDeleteReceipt, useUndoPayLater } from '@/hooks/useReceiptWrites';
import { PurchasePlan } from '@/components/PurchasePlan';
import { Chip } from '@/components/Chip';
import { PAYLATER_PROVIDER_LABEL } from '@/lib/paylater';
import { Icon, ICON_SM } from '@/components/Icon';
import { log } from '@/lib/log';
import { useTransaction } from '@/hooks/useTransaction';
import { useTranslateMissing } from '@/hooks/useTranslateMissing';
import { useStoreLink } from '@/hooks/useStoreLink';
import { Press } from '@/components/primitives/Pressable';
import { t, tr, trStored } from '@/i18n';
import { itemName } from '@/i18n/itemName';
import { itemCount, itemsDisappear, linkedTo, payLaterDue, receiptDiffNote } from '@/i18n/compose';
import { formatDay, formatDayWithWeekday, relativeDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useActionToast } from '@/hooks/useActionToast';
import { formatCount, currentDigits } from '@/lib/money';
import { formatNumber } from '@/lib/format';
import { asWritten } from '@/lib/bidi';
import { receiptSourceLabel } from '@/services/receipts/sourceLabel';
import { groupItems } from '@/services/receipts/groupItems';

// A schema itemKind -> the receipt-item Dutch "kind" vocabulary + category-colour token ReceiptItemRow
// expects (prototype/parts/7-js.html's KINDKEY, task-9-brief.md). Receipts store the English schema
// enum (schema.ts's receiptItems.itemKind), not that vocabulary directly.
export const KIND_WORD: Record<string, string> = { staple: 'staple', fresh: 'fresh', snack: 'snack', drink: 'drink', alcohol: 'drink', ready_meal: 'ready-made', household: 'household', personal_care: 'personal care', nonfood: 'non-food', other: 'non-food' };
export const KIND_COLOR: Record<string, string> = { staple: CATEGORY_KEY.groceries, fresh: 'vers', snack: CATEGORY_KEY.eatingOut, drink: CATEGORY_KEY.transport, alcohol: CATEGORY_KEY.transport, ready_meal: CATEGORY_KEY.clothing, household: CATEGORY_KEY.household, personal_care: CATEGORY_KEY.savings, nonfood: CATEGORY_KEY.other, other: CATEGORY_KEY.other };

// "2×" for a merged row; a line's own amount follows ("0,5 kg", "3×"): "2× · 0,5 kg" is two lines of half a kilo.
function qtyLabel(count: number, qty: number, lang: Lang): string | undefined {
  const own = !Number.isInteger(qty) ? `${formatNumber(qty, { lang, digits: currentDigits(lang), decimals: Math.min(3, String(qty).split('.')[1]?.length ?? 0) })} kg` : qty > 1 ? `${formatCount(qty, { lang })}×` : null;
  const times = count > 1 ? `${formatCount(count, { lang })}×` : null;
  return [times, own].filter(Boolean).join(' · ') || undefined;
}

export function ReceiptDetail({ id }: { id: string }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const openDialog = useOverlay((s) => s.openDialog);
  const closeDialog = useOverlay((s) => s.closeDialog);
  const toast = useOverlay((s) => s.showToast);
  // The demo's toast; outside demo (Phase 4) the receipt is deleted first.
  const showToast = useActionToast();
  const demo = useSession((s) => s.demo);
  const del = useDeleteReceipt();
  const addMut = useAddItem();
  const undoMut = useUndoPayLater();
  const openSheet = useOverlay((s) => s.openSheet);
  const now = useClock();
  async function onDelete() {
    closeDialog();
    if (demo) return showToast(t('receipt-deleted', lang));
    try {
      await del.mutateAsync(receipt!.id);
      router.back();
      toast(t('receipt-deleted', lang));
    } catch (e) {
      log.error('receipt.delete failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }
  async function onNotPayLater() {
    if (demo) return showToast(t('removed-from-outstanding', lang));
    try {
      await undoMut.mutateAsync(receipt!.id);
      toast(t('removed-from-outstanding', lang));
    } catch (e) {
      log.error('receipt.undoPayLater failed', String(e));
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
  const { data: receipt } = useReceipt(Number(id));
  useTranslateMissing(receipt?.missing);
  const [original, setOriginal] = useState(false);
  const { data: tx } = useTransaction(receipt?.transactionId ?? 0);
  // Winkels (stores spec §3.1): the shop's name opens its store (by the bank row's key once linked, else the name).
  const storeLink = useStoreLink({ name: receipt?.merchant ?? null, key: tx?.merchantKey ?? null, hasDocs: true });

  if (receipt === undefined) return null; // still loading
  // An unknown id (a stale link, a deleted receipt): the header stays so there is always a way back, and
  // the body says what happened with one button — the same not-found state as PlanFixedDetail.
  if (receipt === null) {
    return <NotFound testID="screen-receipt-detail" back={{ label: t('back', lang), onPress: () => goBack(router, '/money/transactions') }} icon="receipt" text={t('this-receipt-was-not-found', lang)} action={{ label: t('to-transactions', lang), onPress: () => router.replace('/money/transactions') }} />;
  }

  const groups = groupItems(receipt.items);
  const productCount = receipt.items.filter((i) => i.priceCents >= 0).length;
  // A receipt typed in by hand has no merchant until the owner names it.
  const merchant = receipt.merchant || t('receipt', lang);
  const shop = receipt.store ? `${merchant}, ${receipt.store}` : merchant;
  // Frame receipt-detail-note: a receipt with a quiet note keeps the review layout (every line, no card).
  const noted = receipt.note != null;
  // An order mail's lines are not classified: no kind chip until they are (the prototype's mail frames show none).
  const mailLines = receipt.source === 'mail';
  // A line in the language of the app, with what was printed or mailed under it (UI spec §5.56).
  const lineName = (item: (typeof receipt.items)[number]) => itemName(item, lang, { shown: receipt.shown?.[item.id], original: receipt.asReceived || original });
  const names = (item: (typeof receipt.items)[number]) => {
    const n = lineName(item);
    return { name: n.main === item.name ? asWritten(n.main, lang) : n.main, sub: n.printed === null ? undefined : asWritten(n.printed, lang) };
  };
  const translated = original || receipt.items.some((i) => lineName(i).printed !== null);
  // Google's badge when it had a part in one line; otherwise the owner's model, when it had.
  const by = !original && (['google', 'model'] as const).find((who) => receipt.items.some((i) => receipt.shown?.[i.id]?.by === who));
  const itemSheet = (item: (typeof receipt.items)[number]) => openSheet('item-edit', demo ? { name: itemName(item, lang).main, priceCents: item.priceCents } : { itemId: item.id, receiptId: receipt.id, name: item.name, priceCents: item.priceCents, product: item.canonicalName ?? undefined, subcategoryId: item.subcategoryId ?? undefined });

  return (
    <View testID={noted ? 'screen-receipt-detail-note' : receipt.payLater ? 'screen-receipt-detail-paylater' : mailLines ? 'screen-receipt-detail-mail' : 'screen-receipt-detail'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader
        back={{ label: t('back', lang), onPress: () => goBack(router, '/money/transactions') }}
        right={( // at a large text size one under the other, not off the page
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', columnGap: 12, flexShrink: 1 }}>
            {translated && <OriginalToggle on={original} onPress={() => setOriginal((v) => !v)} />}
            <Button label={t('edit', lang)} variant="text" onPress={() => openSheet('receipt-store', demo ? {} : { receiptId: receipt.id, merchant: receipt.merchant, store: receipt.store })} />
          </View>
        )}
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        {/* prototype/parts/3-scan-plan.html:52 `.kv` has `style="margin-top:4px"` on this first row —
            task-9-fix-round-3: without it the merchant line sits flush under the header instead of 4px
            below it (the header itself, incl. BrandMini, measures pixel-identical to the reference).
            task-9-fix-round-4: `.kv` is also `min-height:32px` — this row's own content (16/24 name +
            14/20 date) is only 24px tall, so without the min-height it and everything below it sit 8px
            too high; the second `.kv` row below already reaches 32px on its own (the `t-amount-l` line
            height), which is why only this one needed it. */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, minHeight: 32 }}>
          {storeLink ? (
            <Press accessibilityRole="link" onPress={() => router.push(storeLink)} style={{ flexShrink: 1 }}>
              <Txt style="title" weight="500">{shop}</Txt>
            </Press>
          ) : <Txt style="title" weight="500">{shop}</Txt>}
          <Txt style="meta" color={color['ink-2']}>{(noted ? formatDayWithWeekday : formatDay)(receipt.purchasedAt.slice(0, 10), lang)}</Txt>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <MoneyText cents={receipt.totalCents} size="l" color={color.ink} />
          <Txt style="meta" color={color['ink-2']}>{noted ? t('total-2', lang) : itemCount(productCount, lang)}</Txt>
        </View>

        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{receiptSourceLabel(receipt, lang)}</Txt>

        {/* An order e-mail is a normal receipt: while its bank payment has not arrived, one quiet line says so (nothing to confirm). */}
        {receipt.source === 'mail' && receipt.transactionId == null && !receipt.payLater && !receipt.refundedAt && (
          <>
            <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('not-linked-to-a-payment-yet', lang)}</Txt>
            <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('the-bank-payment-has-not-appeared-yet-it-links-b', lang)}</Txt>
          </>
        )}
        {receipt.payLater && (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              {receipt.payLater.nextDue && <Chip variant="status" status="tight" sm label={payLaterDue(formatDay(receipt.payLater.nextDue, 'en'), lang)} />}
              <Chip variant="category" categoryKey={CATEGORY_KEY.outstanding} sm label={PAYLATER_PROVIDER_LABEL[receipt.payLater.provider] ?? receipt.payLater.provider} />
            </View>
            <PurchasePlan installments={receipt.payLater.parts} perInstallmentCents={receipt.payLater.perPartCents}
              nextDateLabel={receipt.payLater.nextDue ? formatDay(receipt.payLater.nextDue, lang) : '—'} orderNumber={receipt.orderId ?? '—'} />
          </>
        )}

        {noted && tx && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
            <Txt style="meta" color={color['ink-2']}>{linkedTo(merchant, receipt.totalCents, relativeDay(receipt.purchasedAt.slice(0, 10), now, 'en'), lang)}</Txt>
            <Icon name="check" size={ICON_SM} color={color.fine} />
          </View>
        )}
        {receipt.note?.reason === 'date_invalid' && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{tr('Check the date', lang)}</Txt>}
        {receipt.note?.reason === 'no_items' && (
          <Press onPress={() => { void onAddItem(); }} style={{ marginTop: 12, alignSelf: 'flex-start' }}>
            <Txt style="meta" color={color['ink-2']}>{tr('No items read · + Add item', lang)}</Txt>
          </Press>
        )}
        {receipt.note && (receipt.note.reason === 'sum_mismatch' || receipt.note.reason === 'one_line_off') && receipt.note.diffCents > 0 && (
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{receiptDiffNote(receipt.note.diffCents, lang)}</Txt>
        )}

        {!noted && tx && (
          <>
            <SectionHeader title={t('transaction', lang)} />
            <View style={{ borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.rule }}>
              <ListRow
                title={tx.name}
                sub={tx.categoryKey ? `${tx.dateLabel} · ${trStored(tx.categoryLabel ?? '', lang)}` : tx.dateLabel}
                right={<><MoneyText cents={tx.amountCents} size="m" sign="none" /><RowChevron /></>}
                onPress={() => router.push(`/money/transactions/${tx.id}`)}
              />
            </View>
          </>
        )}

        {noted ? (
          <View style={{ marginTop: 20 }}>
            <List>
              {receipt.items.map((item, n) => (
                <ReceiptItemRow
                  key={`${item.id}-${n}`}
                  {...names(item)}
                  qty={item.qty > 1 ? `${formatCount(item.qty, { lang })}×` : undefined}
                  kind={item.discount || (mailLines && item.kind == null) ? undefined : tr(KIND_WORD[item.kind ?? 'other'] ?? 'non-food', lang)}
                  kindKey={item.discount || (mailLines && item.kind == null) ? undefined : KIND_COLOR[item.kind ?? 'other']}
                  priceCents={item.priceCents}
                  discount={item.discount}
                  discountLabel={item.discount ? tr('discount', lang) : undefined}
                  onPress={() => itemSheet(item)}
                />
              ))}
            </List>
          </View>
        ) : (
          <>
            <SectionHeader title={t('items', lang)} />
            <List card>
              {groups.flatMap((g) => {
                // A product with a Bonus keeps its row (chip, ink); the prototype's discount row sits directly under it.
                const row = (
                  <ReceiptItemRow
                    key={g.key}
                    {...names(g.item)}
                    qty={qtyLabel(g.count, g.item.qty, lang)}
                    kind={g.item.discount || (mailLines && g.item.kind == null) ? undefined : tr(KIND_WORD[g.item.kind ?? 'other'] ?? 'non-food', lang)}
                    kindKey={g.item.discount || (mailLines && g.item.kind == null) ? undefined : KIND_COLOR[g.item.kind ?? 'other']}
                    priceCents={g.priceCents}
                    discount={g.item.discount}
                    onPress={() => itemSheet(g.item)}
                  />
                );
                return g.discountCents > 0 && !g.item.discount
                  ? [row, <ReceiptItemRow key={`${g.key}d`} name={t('bonus-discount', lang)} priceCents={-g.discountCents} discount />]
                  : [row];
              })}
            </List>
          </>
        )}

        {by && <TranslatedBy by={by} />}

        {/* The pay-later frame has no "+ Add item": its actions are the undo and the delete, four apart. */}
        {receipt.payLater ? (
          <Button label={t('remove-from-outstanding', lang)} variant="text" padding={0} style={{ marginTop: 32, alignSelf: 'flex-start' }} onPress={() => { void onNotPayLater(); }} />
        ) : (
          <Press onPress={() => { void onAddItem(); }} style={{ marginTop: 12, alignSelf: 'flex-start' }}>
            <Txt weight="500" color={color.brand} textStyle={{ fontSize: 16, lineHeight: 24 }}>{t('add-item', lang)}</Txt>
          </Press>
        )}

        <Button
          label={t('delete-receipt', lang)}
          variant="text"
          color={color.over}
          padding={0}
          style={{ marginTop: receipt.payLater ? 4 : 32, alignSelf: 'flex-start' }}
          onPress={() => openDialog('delete-receipt', {
            title: t('delete-receipt-2', lang),
            body: itemsDisappear(productCount, lang),
            actions: [
              { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
              { label: t('delete', lang), variant: 'danger', onPress: () => { void onDelete(); } },
            ],
          })}
        />
      </ScrollView>
    </View>
  );
}
