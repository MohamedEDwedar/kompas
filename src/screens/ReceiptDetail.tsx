import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useRouter } from 'expo-router';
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
import { NotFound } from '@/components/NotFound';
import { useTheme } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useReceipt } from '@/hooks/useReceipt';
import { useDeleteReceipt } from '@/hooks/useReceiptWrites';
import { log } from '@/lib/log';
import { useTransaction } from '@/hooks/useTransaction';
import { useStoreLink } from '@/hooks/useStoreLink';
import { Press } from '@/components/primitives/Pressable';
import { t, tr, trStored } from '@/i18n';
import { itemName } from '@/i18n/itemName';
import { itemCount, itemsDisappear } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { useActionToast } from '@/hooks/useActionToast';
import { formatCount, currentDigits } from '@/lib/money';
import { formatNumber } from '@/lib/format';
import { groupItems } from '@/services/receipts/groupItems';

// A schema itemKind -> the receipt-item Dutch "kind" vocabulary + category-colour token ReceiptItemRow
// expects (prototype/parts/7-js.html's KINDKEY, task-9-brief.md). Receipts store the English schema
// enum (schema.ts's receiptItems.itemKind), not that vocabulary directly.
// Exported so ReceiptReview (Task 10) can label the same receipt items the same way instead of
// re-declaring this lookup.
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
  const { data: receipt } = useReceipt(Number(id));
  const { data: tx } = useTransaction(receipt?.transactionId ?? 0);
  // Winkels (stores spec §3.1): the shop's name opens its store (by the bank row's key once linked, else the name).
  const storeLink = useStoreLink({ name: receipt?.merchant ?? null, key: tx?.merchantKey ?? null, hasDocs: true });

  if (receipt === undefined) return null; // still loading
  // An unknown id (a stale link, a deleted receipt): the header stays so there is always a way back, and
  // the body says what happened with one button — the same not-found state as PlanFixedDetail.
  if (receipt === null) {
    return <NotFound testID="screen-receipt-detail" back={{ label: t('back', lang), onPress: () => router.back() }} icon="receipt" text={t('this-receipt-was-not-found', lang)} action={{ label: t('to-transactions', lang), onPress: () => router.replace('/transactions') }} />;
  }

  const groups = groupItems(receipt.items);
  const productCount = receipt.items.filter((i) => i.priceCents >= 0).length;
  const shop = receipt.store ? `${receipt.merchant}, ${receipt.store}` : receipt.merchant;

  return (
    <View testID="screen-receipt-detail" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader
        back={{ label: t('back', lang), onPress: () => router.back() }}
        right={<Button label={t('edit', lang)} variant="text" onPress={() => router.push(`/scan/review/${receipt.id}`)} />}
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
          <Txt style="meta" color={color['ink-2']}>{formatDay(receipt.purchasedAt.slice(0, 10), lang)}</Txt>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <MoneyText cents={receipt.totalCents} size="l" color={color.ink} />
          <Txt style="meta" color={color['ink-2']}>{itemCount(productCount, lang)}</Txt>
        </View>

        {tx && (
          <>
            <SectionHeader title={t('transaction', lang)} />
            <View style={{ borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.rule }}>
              <ListRow
                title={tx.name}
                sub={tx.categoryKey ? `${tx.dateLabel} · ${trStored(tx.categoryLabel ?? '', lang)}` : tx.dateLabel}
                right={<><MoneyText cents={tx.amountCents} size="m" sign="none" /><RowChevron /></>}
                onPress={() => router.push(`/transactions/${tx.id}`)}
              />
            </View>
          </>
        )}

        <SectionHeader title={t('items', lang)} />
        <List card>
          {groups.flatMap((g) => {
            const n = itemName(g.item, lang);
            // A product with a Bonus keeps its row (chip, ink); the prototype's discount row sits directly under it.
            const row = (
            <ReceiptItemRow
              key={g.key}
              name={n.main}
              sub={n.printed ?? undefined}
              qty={qtyLabel(g.count, g.item.qty, lang)}
              kind={g.item.discount ? undefined : tr(KIND_WORD[g.item.kind ?? 'other'] ?? 'non-food', lang)}
              kindKey={g.item.discount ? undefined : KIND_COLOR[g.item.kind ?? 'other']}
              priceCents={g.priceCents}
              discount={g.item.discount}
            />
            );
            return g.discountCents > 0 && !g.item.discount
              ? [row, <ReceiptItemRow key={`${g.key}d`} name={t('bonus-discount', lang)} priceCents={-g.discountCents} discount />]
              : [row];
          })}
        </List>

        <Button
          label={t('delete-receipt', lang)}
          variant="text"
          color={color.over}
          padding={0}
          style={{ marginTop: 32, alignSelf: 'flex-start' }}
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
