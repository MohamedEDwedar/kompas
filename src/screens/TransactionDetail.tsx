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
import { useReceipt } from '@/hooks/useReceipt';
import { useMerchantCount } from '@/hooks/useMerchantCount';
import { useClearReview } from '@/hooks/useClearReview';
import { t, tr } from '@/i18n';
import { partOfFixedCost, receiptItems } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { useActionToast } from '@/hooks/useActionToast';
import { useDismissPurchase, useSettlePurchase } from '@/hooks/usePlanWrites';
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
  const { openSheet, showToast: toast } = useOverlay();
  // Outside demo the plain row's "mark as" actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const settleMut = useSettlePurchase();
  const dismissMut = useDismissPurchase();
  const { data: tx } = useTransaction(id);
  useClearReview(tx);
  const { data: receipt } = useReceipt(tx?.receiptId);
  const { data: applyCount } = useMerchantCount(tx?.merchantKey ?? '', tx?.id ?? 0);

  const back = useMemo(() => ({ label: t('transacties', lang), onPress: () => router.back() }), [lang, router]);

  // Phase 6c: outside demo the pending purchase's actions are stored; a dismissed one has left the list.
  const pendingAction = (p: Promise<unknown>, doneId: string, leave: boolean) => {
    p.then(() => { toast(t(doneId, lang)); if (leave) router.back(); }, (e) => { log.error('purchase action failed', String(e)); toast(t('opslaan-mislukt-probeer-het-opnieuw', lang)); });
  };

  if (tx === undefined) return null; // still loading
  // An unknown id (a stale link, a deleted row): the header stays so there is always a way back, and the
  // body says what happened with one button — the same not-found state as PlanFixedDetail.
  if (tx === null) {
    return <NotFound testID="screen-tx-detail-notfound" back={back} icon="tx" text={t('deze-transactie-is-niet-gevonden', lang)} action={{ label: t('naar-transacties', lang), onPress: () => router.replace('/transactions') }} />;
  }

  const isPending = tx.pending;
  const isCommitment = !!tx.commitmentLabel;

  return (
    <View testID={`screen-${isPending ? 'tx-detail-pending' : isCommitment ? 'tx-detail-commit' : 'tx-detail'}`} style={{ flex: 1, backgroundColor: color.paper }}>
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
          <Txt style="title">{tx.name}</Txt>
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
            <Chip label={t('in-afwachting')} variant="status" status="tight" sm />
            {/* prototype/parts/4b-extra-screens.html:116 — the brand-name id `klarna` (same text in every language). */}
            {tx.klarnaInstalments != null && <Chip label={t('klarna', lang)} variant="category" categoryKey="openstaand" sm />}
          </View>
        ) : (
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>
            {tx.dateLabel} · {tx.accountRoleLabel} <LtrText style="meta" color={color['ink-2']}>{tx.accountIbanMasked}</LtrText>
          </Txt>
        )}

        {isCommitment && (
          <Card style={{ marginTop: 20, paddingHorizontal: 16, paddingVertical: 4 }}>
            <Switch value onChange={() => { /* demo: visual-only, no persistence */ }} label={partOfFixedCost(tx.commitmentLabel!, lang)} sub={t('zet-uit-om-te-ontkoppelen', lang)} />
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
            {t('nog-niet-gezien-op-je-bankrekening-telt-al-mee-i', lang)}
          </Txt>
        )}

        {isPending && demo && (
          <>
            <SectionHeader title={t('artikelen', lang)} />
            {/* prototype/parts/4b-extra-screens.html:124-127 — bol.com's own two items; no purchases/
                items table yet (see the module comment), so these are the demo's own fixed content, shown only in demo. */}
            <List card>
              <ReceiptItemRow name={t('sneakers-maat-43', lang)} priceCents={8995} />
              <ReceiptItemRow name={t('sokken-3-pack', lang)} priceCents={1305} />
            </List>
          </>
        )}

        {/* prototype/parts/4b-extra-screens.html:102 (commitment) and :128 (pending) both have a
            Categorie section — only the plain variant is missing one from the code below; the
            pending variant's own tx.categoryKey is already the merchant-rule-suggested category
            (useTransactions.ts's mapTxRow), so this renders identically for every variant. */}
        <SectionHeader title={t('categorie', lang)} link={{ label: t('wijzig', lang), onPress: () => openSheet('category', { txId: tx.id, merchant: tx.name, selectedKey: tx.categoryKey ?? undefined, applyCount: applyCount ?? 0 }) }} />
        {tx.categoryKey && (
          <View style={{ flexDirection: 'row' }}>
            <Chip label={tr(tx.categoryLabel ?? '', lang)} variant="category" categoryKey={tx.categoryKey} />
          </View>
        )}

        {!isPending && (
          <>
            <SectionHeader title={t('bon', lang)} />
            {tx.receiptId && receipt ? (
              <Press
                onPress={() => router.push(`/receipts/${receipt.id}`)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8, borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.rule }}
              >
                <Icon name="receipt" color={color['ink-2']} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  {/* ReceiptDetail.tsx's own productCount: a discount line isn't an "item" (fixture.ts's
                      comment on receipt id 2 — 15 rows, 14 items, discount doesn't count). */}
                  <Txt weight="500" numberOfLines={1}>{receiptItems(receipt.merchant, receipt.items.filter((i) => !i.discount).length, lang)}</Txt>
                  <Txt style="meta" color={color['ink-2']}>{formatDay(receipt.purchasedAt.slice(0, 10), lang)}</Txt>
                </View>
                <MoneyText cents={receipt.totalCents} size="m" />
                <RowChevron />
              </Press>
            ) : (
              <Button label={t('koppel-bon', lang)} variant="secondary" onPress={() => openSheet('link-receipt', { transactionId: tx.id, ...(tx.valueDate ? { aroundDate: tx.valueDate, aroundDateNl: formatDay(tx.valueDate, 'nl') } : {}) })} />
            )}
          </>
        )}

        {!isPending && (
          <>
            <SectionHeader title={t('bankomschrijving', lang)} />
            <CopyBlock text={tx.descriptionRaw} />
          </>
        )}

        {isPending ? (
          <View style={{ marginTop: 32, gap: 4 }}>
            <Button
              label={t('betaald-met-cadeaukaart-of-contant', lang)}
              variant="text"
              padding={0}
              onPress={() => (demo ? showToast(t('gemarkeerd-als-betaald-met-cadeaukaart', lang)) : pendingAction(settleMut.mutateAsync(tx.id), 'gemarkeerd-als-betaald-met-cadeaukaart', false))}
            />
            <Button
              label={t('negeer-deze-aankoop', lang)}
              variant="text"
              color={color.over}
              padding={0}
              onPress={() => (demo ? showToast(t('aankoop-genegeerd', lang)) : pendingAction(dismissMut.mutateAsync(tx.id), 'aankoop-genegeerd', true))}
            />
          </View>
        ) : !isCommitment ? (
          // prototype/parts/2-shell.html:171-174 (plain) has these two text links; s-tx-detail-commit
          // (prototype/parts/4b-extra-screens.html:92-108) ends right after the bank description — a
          // commitment is already a confirmed fixed cost, so there's nothing left to "mark as".
          <View style={{ marginTop: 32, gap: 4 }}>
            <Button label={t('markeer-als-vaste-last', lang)} variant="text" padding={0} onPress={() => showToast(t('kandidaat-aangemaakt-bevestig-in-plan', lang))} />
            <Button label={t('markeer-als-inkomen', lang)} variant="text" padding={0} onPress={() => showToast(t('kandidaat-aangemaakt-bevestig-in-plan', lang))} />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}
