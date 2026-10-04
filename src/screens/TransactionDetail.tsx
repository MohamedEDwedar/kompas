import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useMemo } from 'react';
import { useRouter } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { Avatar } from '@/components/Avatar';
import { MoneyText } from '@/components/MoneyText';
import { SectionHeader } from '@/components/SectionHeader';
import { Chip } from '@/components/Chip';
import { Card } from '@/components/Card';
import { Switch } from '@/components/Switch';
import { Button } from '@/components/Button';
import { Icon, RowChevron } from '@/components/Icon';
import { CopyBlock } from '@/components/CopyBlock';
import { PurchasePlan } from '@/components/PurchasePlan';
import { List } from '@/components/List';
import { ReceiptItemRow } from '@/components/ReceiptItemRow';
import { Press } from '@/components/primitives/Pressable';
import { NotFound } from '@/components/NotFound';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useTransaction } from '@/hooks/useTransaction';
import { useTxSplit } from '@/hooks/useSharingSplit';
import { KvRow } from '@/components/KvRow';
import { useReceipt } from '@/hooks/useReceipt';
import { useMerchantCount } from '@/hooks/useMerchantCount';
import { useClearReview } from '@/hooks/useClearReview';
import { useStoreLink } from '@/hooks/useStoreLink';
import { t, trStored } from '@/i18n';
import { owesYou, partOfFixedCost, payLaterDue, receiptItems } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { receiptSourceLabel } from '@/services/receipts/sourceLabel';
import { useActionToast } from '@/hooks/useActionToast';
import { useCandidateFromTransaction, useDismissPurchase, useRelinkToCommitment, useSettlePurchase, useUnlinkFromCommitment } from '@/hooks/usePlanWrites';
import { log } from '@/lib/log';

// bol.com's order number lives only in its raw description text (no order-number field/purchases
// table yet, fixture.ts's own comment: "Phase 6 moves it") — derived here rather than fabricated.
function orderNumberFrom(descriptionRaw: string): string | null {
  return /bestelnummer ([\d ]+)/i.exec(descriptionRaw)?.[1]?.trim() ?? null;
}

export function TransactionDetail({ id }: { id: string }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const toast = useOverlay((s) => s.showToast);
  // The demo toasts the prototype's result; outside demo the "mark as" links and the unlink switch store it (U2).
  const showToast = useActionToast();
  const candidateMut = useCandidateFromTransaction();
  const unlinkMut = useUnlinkFromCommitment();
  const relinkMut = useRelinkToCommitment();
  const settleMut = useSettlePurchase();
  const dismissMut = useDismissPurchase();
  const { data: tx } = useTransaction(id);
  useClearReview(tx);
  const { data: txSplit } = useTxSplit(tx ? Number(tx.id) : undefined, !!tx && !tx.pending && !tx.commitmentLabel && tx.amountCents < 0);
  const { data: receipt } = useReceipt(tx?.receiptId);
  const { data: applyCount } = useMerchantCount(tx?.merchantKey ?? '', tx?.id ?? 0);
  // Winkels (stores spec §3.1): the name opens the store — a receipt or an order makes the payee a shop.
  const storeLink = useStoreLink({ key: tx?.merchantKey ?? null, hasDocs: !!tx && (tx.receiptId != null || tx.pending || tx.mail) });

  const back = useMemo(() => ({ label: t('transactions', lang), onPress: () => router.back() }), [lang, router]);

  // Phase 6c: outside demo the pending purchase's actions are stored; a dismissed one has left the list.
  const pendingAction = (p: Promise<unknown>, doneId: string, leave: boolean) => {
    p.then(() => { toast(t(doneId, lang)); if (leave) router.back(); }, (e) => { log.error('purchase action failed', String(e)); toast(t('couldn-t-save-try-again', lang)); });
  };

  const markAs = (txId: number, kind: 'commitment' | 'income') => {
    if (demo) return toast(t('candidate-created-confirm-in-plan', lang));
    candidateMut.mutateAsync({ txId, kind }).then(
      () => toast(t('candidate-created-confirm-in-plan', lang)),
      (e) => { log.error('plan.candidate from transaction failed', String(e)); toast(t('couldn-t-save-try-again', lang)); },
    );
  };
  // The switch is a real toggle: off unlinks the row, on gives it back to its fixed cost.
  const toggleLink = (txId: number, linked: boolean) => {
    if (demo) return;
    (linked ? unlinkMut : relinkMut).mutateAsync(txId).catch((e) => { log.error('plan.unlink failed', String(e)); toast(t('couldn-t-save-try-again', lang)); });
  };

  if (tx === undefined) return null; // still loading
  // An unknown id (a stale link, a deleted row): the header stays so there is always a way back, and the
  // body says what happened with one button — the same not-found state as PlanFixedDetail.
  if (tx === null) {
    return <NotFound testID="screen-tx-detail-notfound" back={back} icon="tx" text={t('this-transaction-was-not-found', lang)} action={{ label: t('to-transactions', lang), onPress: () => router.replace('/transactions') }} />;
  }

  const isPending = tx.pending;
  const isCommitment = !!tx.commitmentLabel;
  const unlinkedLabel = !isCommitment && !demo ? tx.unlinkedCommitmentLabel ?? null : null;

  return (
    <View testID={`screen-${isPending ? 'tx-detail-pending' : isCommitment ? 'tx-detail-commit' : txSplit?.split ? 'tx-detail-split' : txSplit && demo ? 'tx-detail-household' : 'tx-detail'}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={back} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        {/* prototype/parts/4b-extra-screens.html:96,114 (commitment, pending) and 2-shell.html:151 (plain)
            all show the hero amount with no minus sign, even for debits — MoneyText's own "auto" default
            is for list rows/summaries where the sign disambiguates in/out, not needed on this dedicated
            per-transaction screen. Same three lines also all set `style="margin-top:8px"` on this
            `.t-amount-l` — task-9-fix-round-3: without it the amount sits flush under the header instead
            of 8px below it, which reads as "everything below the header offset" once the header's own
            geometry (measured pixel-for-pixel against the reference, incl. BrandMini) turned out fine. */}
        <View style={{ marginTop: 8 }}>
          <MoneyText cents={tx.amountCents} size="l" color={color.ink} sign="none" testID="tx-amount" />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 }}>
          <Avatar initials={tx.initials} categoryKey={tx.categoryKey} income={tx.income} />
          {/* prototype/parts/2-shell.html:152 (plain), 4b-extra-screens.html:97,115 (commitment,
              pending) all use `.t-title` (600 22px/28px) for the merchant name here, not body text at
              600 weight — task-9 fix-round-4: `weight="600"` alone left it at the 16px body size. */}
          {storeLink ? (
            <Press accessibilityRole="link" accessibilityLabel={tx.name} onPress={() => router.push(storeLink)} style={{ flexShrink: 1 }}>
              <Txt style="title">{tx.name}</Txt>
            </Press>
          ) : <Txt style="title">{tx.name}</Txt>}
        </View>

        {isPending ? (
          // The plain variant's meta is a `.t-meta` text line (14/20) and takes the 4px gap below the
          // name row. This one is a chip row: `.chip.sm` is 22px (1-head.html:205) against that 20px
          // line box, so the row already carries the extra 2px above and below and a 4px margin on top
          // of it double-counts — measured 23px from the name row where the reference has 19px.
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {/* prototype/parts/4b-extra-screens.html:116 — the date is followed by a middot before the
                chip row (task-9 fix-round-4: it was missing). */}
            <Txt style="meta" color={color['ink-2']}>{tx.dateLabel} ·</Txt>
            <Chip label={t('e-mail')} sm />
            <Chip label={tx.klarnaNextDate ? payLaterDue(formatDay(tx.klarnaNextDate, 'en'), lang) : t('pending')} variant="status" status="tight" sm />
            {/* prototype/parts/4b-extra-screens.html:116 — the pay-later brand-name id (same text in every language). */}
            {tx.klarnaInstalments != null && <Chip label={t('klarna', lang)} variant="category" categoryKey={CATEGORY_KEY.outstanding} sm />}
          </View>
        ) : (
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>
            {tx.dateLabel} · {tx.method ? `${tx.method} · ` : ''}{tx.accountRoleLabel} <LtrText style="meta" color={color['ink-2']}>{tx.accountIbanMasked}</LtrText>
          </Txt>
        )}

        {(isCommitment || unlinkedLabel) && (
          <Card style={{ marginTop: 20, paddingHorizontal: 16, paddingVertical: 4 }}>
            <Switch value={isCommitment} onChange={() => toggleLink(tx.id, isCommitment)} label={partOfFixedCost((tx.commitmentLabel ?? unlinkedLabel)!, lang)} sub={isCommitment ? t('switch-off-to-unlink', lang) : undefined} />
          </Card>
        )}

        {isPending && tx.klarnaInstalments && tx.klarnaPerInstalmentCents != null && tx.klarnaNextDate && (
          <PurchasePlan
            installments={tx.klarnaInstalments}
            perInstallmentCents={tx.klarnaPerInstalmentCents}
            nextDateLabel={formatDay(tx.klarnaNextDate, lang)}
            orderNumber={orderNumberFrom(tx.descriptionRaw) ?? ''}
          />
        )}

        {isPending && (
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>
            {t('not-seen-on-your-bank-account-yet-already-counts', lang)}
          </Txt>
        )}

        {isPending && demo && (
          <>
            <SectionHeader title={t('items', lang)} />
            {/* prototype/parts/4b-extra-screens.html:124-127 — bol.com's own two items; no purchases/
                items table yet (see the module comment), so these are the demo's own fixed content, shown only in demo. */}
            <List card>
              <ReceiptItemRow name={t('sneakers-size-43', lang)} priceCents={8995} />
              <ReceiptItemRow name={t('socks-3-pack', lang)} priceCents={1305} />
            </List>
          </>
        )}

        {/* prototype/parts/7b-extra-js.html Screen/TransactionDetail-Split: the split and what each member owes. */}
        {txSplit?.split && (
          <Card padded={false} style={{ marginTop: 12, paddingVertical: 12, paddingHorizontal: 16 }}>
            <KvRow k={t('split-with-the-household', lang)} v={<View style={{ direction: 'ltr' }}><Chip label={txSplit.split.ratio} sm /></View>} />
            <KvRow k={t('your-share', lang)} v={<MoneyText cents={txSplit.split.yourShareCents} size="m" />} />
            {txSplit.split.owes.map((o) => <KvRow key={o.name} k={owesYou(trStored(o.name, lang), lang)} v={<MoneyText cents={o.cents} size="m" />} />)}
          </Card>
        )}

        {/* prototype/parts/4b-extra-screens.html:102 (commitment) and :128 (pending) both have a
            Categorie section — only the plain variant is missing one from the code below; the
            pending variant's own tx.categoryKey is already the merchant-rule-suggested category
            (useTransactions.ts's mapTxRow), so this renders identically for every variant. */}
        <SectionHeader title={t('category', lang)} link={{ label: t('change', lang), onPress: () => openSheet('category', { txId: tx.id, merchant: tx.name, selectedKey: tx.categoryKey ?? undefined, applyCount: applyCount ?? 0 }) }} />
        {tx.categoryKey && (
          <View style={{ flexDirection: 'row' }}>
            <Chip label={trStored(tx.categoryLabel ?? '', lang)} variant="category" categoryKey={tx.categoryKey} />
          </View>
        )}

        {!isPending && (
          <>
            <SectionHeader title={t('receipt', lang)} />
            {tx.receiptId && receipt ? (
              <Press
                testID="tx-receipt-link" onPress={() => router.push(`/receipts/${receipt.id}`)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8, borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.rule }}
              >
                <Icon name="receipt" color={color['ink-2']} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  {/* ReceiptDetail.tsx's own productCount: a discount line isn't an "item" (fixture.ts's
                      comment on receipt id 2 — 15 rows, 14 items, discount doesn't count). */}
                  <Txt weight="500" numberOfLines={1}>{receiptItems(receipt.merchant, receipt.items.filter((i) => !i.discount).length, lang)}</Txt>
                  <Txt style="meta" color={color['ink-2']}>{formatDay(receipt.purchasedAt.slice(0, 10), lang)} · {receiptSourceLabel(receipt, lang)}</Txt>
                </View>
                <MoneyText cents={receipt.totalCents} size="m" />
                <RowChevron />
              </Press>
            ) : (
              <Button label={t('link-receipt', lang)} variant="secondary" onPress={() => openSheet('link-receipt', { transactionId: tx.id, ...(tx.valueDate ? { aroundDate: tx.valueDate, aroundDay: formatDay(tx.valueDate, 'en') } : {}) })} />
            )}
          </>
        )}

        {!isPending && (
          <>
            <SectionHeader title={t('bank-description', lang)} />
            <CopyBlock text={tx.descriptionRaw} />
          </>
        )}

        {isPending ? (
          <View style={{ marginTop: 32, gap: 4 }}>
            <Button
              label={t('paid-with-gift-card-or-cash', lang)}
              variant="text"
              padding={0}
              onPress={() => (demo ? showToast(t('marked-as-paid-with-gift-card', lang)) : pendingAction(settleMut.mutateAsync(tx.id), 'marked-as-paid-with-gift-card', false))}
            />
            <Button
              label={t('dismiss-this-purchase', lang)}
              variant="text"
              color={color.over}
              padding={0}
              onPress={() => (demo ? showToast(t('purchase-dismissed', lang)) : pendingAction(dismissMut.mutateAsync(tx.id), 'purchase-dismissed', true))}
            />
          </View>
        ) : !isCommitment ? (
          // prototype/parts/2-shell.html:171-174 (plain) has these two text links; s-tx-detail-commit
          // (prototype/parts/4b-extra-screens.html:92-108) ends right after the bank description — a
          // commitment is already a confirmed fixed cost, so there's nothing left to "mark as".
          <View style={{ marginTop: 32, gap: 4 }}>
            {txSplit && !txSplit.split && <Button label={t('split-with-the-household', lang)} variant="text" padding={0} onPress={() => openSheet('share-split-purchase', demo ? undefined : { purchase: txSplit.purchase })} />}
            <Button label={t('mark-as-fixed-cost', lang)} variant="text" padding={0} onPress={() => markAs(tx.id, 'commitment')} />
            <Button label={t('mark-as-income', lang)} variant="text" padding={0} onPress={() => markAs(tx.id, 'income')} />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}
