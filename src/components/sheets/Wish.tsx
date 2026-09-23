import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField } from '../primitives/Field';
import { Button } from '../Button';
import { AmountInput } from '../AmountInput';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';

// prototype/parts/5-sheets.html:33-41 Sheet/Wish. Demo mode: saving only closes the sheet and toasts
// (no wishlist persistence yet — task-8-brief.md); the "Wijzig" button is inert in the prototype too
// (no onclick there), so it stays a plain label here rather than inventing behaviour it doesn't have.
export function Wish() {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet } = useOverlay();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const [what, setWhat] = useState('');
  const [amountCents, setAmountCents] = useState<number | null>(null);
  const [link, setLink] = useState('');

  useSheetSticky(<Button label={t('parkeren', lang)} variant="primary" onPress={() => { closeSheet(); showToast(t('geparkeerd-tot-20-sep', lang)); }} />);

  return (
    <>
      <Txt style="title">{t('nieuwe-wens', lang)}</Txt>
      <TextField label={t('wat', lang)} value={what} onChangeText={setWhat} placeholder={t('bijv-sneakers', lang)} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('bedrag', lang)}</Txt>
        <AmountInput valueCents={amountCents} onChange={setAmountCents} />
      </View>
      {/* "https://" is a URL scheme placeholder, not translatable prose (like an IBAN or amount, AGENTS.md §3) */}
      <TextField label={t('link-of-categorie-optioneel', lang)} value={link} onChangeText={setLink} placeholder="https://" />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 8 }}>
        <View>
          <Txt>{t('beslis-over-7-dagen', lang)}</Txt>
          <Txt style="meta" color={color['ink-2']}>{t('14-dagen-vanaf-eur-250', lang)}</Txt>
        </View>
        <Button label={t('wijzig', lang)} variant="text" />
      </View>
    </>
  );
}
