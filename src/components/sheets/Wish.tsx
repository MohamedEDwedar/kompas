import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField } from '../primitives/Field';
import { Button } from '../Button';
import { AmountInput, textToCents } from '../AmountInput';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { decideInDays, parkedUntil } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { log } from '@/lib/log';
import { COOLOFF_DAYS, COOLOFF_LONG_DAYS, COOLOFF_LONG_FROM_CENTS } from '@/engine/wishlist';
import { useActionToast } from '@/hooks/useActionToast';
import { useAddWish } from '@/hooks/usePlanWrites';

// prototype/parts/5-sheets.html:33-41 Sheet/Wish. Demo mode: saving only closes the sheet and toasts the
// prototype's "Geparkeerd tot 20 sep"; the "Wijzig" button is inert in the prototype too (no onclick there).
// Outside demo (Phase 6b, §15.5) it parks the wish — from Check's "Zet op wensenlijst" with that amount and
// category — and the decide line follows the amount (14 days from € 250). The link field keeps a URL.
export function Wish({ amountText, categoryKey = null, label: sharedLabel }: { amountText?: string; categoryKey?: string | null; label?: string } = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const toast = useOverlay((s) => s.showToast);
  const showToast = useActionToast();
  const add = useAddWish();
  const [what, setWhat] = useState(sharedLabel ?? '');
  const [amountCents, setAmountCents] = useState<number | null>(() => (amountText ? textToCents(amountText, lang) : null));
  const [link, setLink] = useState('');
  const [error, setError] = useState<string | null>(null);
  const long = !demo && amountCents != null && amountCents >= COOLOFF_LONG_FROM_CENTS;

  async function onPark() {
    if (demo) { closeSheet(); return showToast(t('parked-until-20-sep', lang)); }
    const label = what.trim();
    if (!label) return setError(t('enter-a-name', lang));
    if (amountCents == null || amountCents <= 0) return setError(t('enter-an-amount', lang));
    closeSheet();
    try {
      const { decideAfter } = await add.mutateAsync({ label, amountCents, categoryKey, url: /^https?:\/\//i.test(link.trim()) ? link.trim() : null });
      toast(parkedUntil(formatDay(decideAfter, 'en'), lang));
    } catch (e) {
      log.error('wishlist.add failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(<Button label={t('parking', lang)} variant="primary" onPress={() => { void onPark(); }} />);

  return (
    <>
      <Txt style="title">{t('new-wish', lang)}</Txt>
      <TextField label={t('what', lang)} value={what} onChangeText={(v) => { setWhat(v); setError(null); }} placeholder={t('e-g-sneakers', lang)} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('amount', lang)}</Txt>
        <AmountInput valueCents={amountCents} initialText={amountText} onChange={(c) => { setAmountCents(c); setError(null); }} />
      </View>
      {/* "https://" is a URL scheme placeholder, not translatable prose (like an IBAN or amount, AGENTS.md §3) */}
      <TextField label={t('link-or-category-optional', lang)} value={link} onChangeText={setLink} placeholder="https://" />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 8 }}>
        <View>
          <Txt>{long ? decideInDays(COOLOFF_LONG_DAYS, false, lang) : demo ? t('decide-in-7-days', lang) : decideInDays(COOLOFF_DAYS, false, lang)}</Txt>
          <Txt style="meta" color={color['ink-2']}>{t('14-days-from-eur-250', lang)}</Txt>
        </View>
        <Button label={t('change', lang)} variant="text" />
      </View>
      {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
    </>
  );
}
