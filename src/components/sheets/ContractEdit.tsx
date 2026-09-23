import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField, FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t, tr } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';

const KIND_OPTIONS = ['energie', 'zorg', 'telefoon', 'internet', 'verzekering', 'anders'] as const;

// prototype/parts/5b-extra-sheets.html:94-105 Sheet/ContractEdit. Demo mode: no props (Cash/Wish/Check's
// own zero-prop precedent).
export function ContractEdit() {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet } = useOverlay();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  // Outside demo the sheet opens empty: the Eneco contract, its linked fixed cost and its reminder
  // line are the demo's own.
  const demo = useSession((s) => s.demo);
  const [kind, setKind] = useState(0);
  const [provider, setProvider] = useState(demo ? 'Eneco' : '');
  const [endDate, setEndDate] = useState(demo ? tr('1 mrt 2027', lang) : '');
  const [noticeDays, setNoticeDays] = useState(demo ? '30' : '');

  useSheetSticky(<Button label={t('opslaan', lang)} variant="primary" onPress={() => { closeSheet(); showToast(t('opgeslagen', lang)); }} />);

  return (
    <>
      <Txt style="title">{demo ? t('energie-eneco', lang) : t('contract', lang)}</Txt>
      <FieldShell label={t('soort', lang)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {KIND_OPTIONS.map((id, i) => (
            <Chip key={id} label={t(id, lang)} variant="filter" pressed={kind === i} onPress={() => setKind(i)} />
          ))}
        </View>
      </FieldShell>
      <TextField label={t('aanbieder', lang)} value={provider} onChangeText={setProvider} />
      <TextField label={t('einddatum', lang)} value={endDate} onChangeText={setEndDate} />
      <TextField label={t('opzegtermijn-dagen', lang)} value={noticeDays} onChangeText={setNoticeDays} />
      {demo && (
        <>
          <FieldShell label={t('gekoppelde-vaste-last', lang)}>
            <Chip label={t('energie-eneco-eur-145', lang)} variant="category" categoryKey="potjes" />
          </FieldShell>
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>
            {t('melding-14-dagen-v-r-de-opzegdeadline-30-jan-en-', lang)}
          </Txt>
        </>
      )}
    </>
  );
}
