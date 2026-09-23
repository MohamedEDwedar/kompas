import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField, FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { Segmented } from '../Segmented';
import { Card } from '../Card';
import { KvRow } from '../KvRow';
import { MoneyText } from '../MoneyText';
import { AmountInput } from '../AmountInput';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';

const MONTH_OPTIONS = ['april', 'oktober', 'anders'] as const;
const KIND_OPTIONS = ['kosten', 'inkomen', 'admin'] as const;

// prototype/parts/5b-extra-sheets.html:42-53 Sheet/ProvisionEdit. Demo mode: no props (Cash/Wish/Check's
// own zero-prop precedent) — the "Per maand opzij" card recomputes live from the yearly amount, same as
// the prototype's provCalc(this).
export function ProvisionEdit() {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet } = useOverlay();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  // Outside demo the sheet opens empty rather than on the demo's "APK + onderhoud € 400".
  const demo = useSession((s) => s.demo);
  const [name, setName] = useState(demo ? t('apk-onderhoud', lang) : '');
  const [yearlyCents, setYearlyCents] = useState<number | null>(demo ? 40000 : null);
  const [month, setMonth] = useState(0);
  const [kind, setKind] = useState(0);
  const monthlyCents = yearlyCents != null ? Math.round(yearlyCents / 12) : 0;

  useSheetSticky(<Button label={t('opslaan', lang)} variant="primary" onPress={() => { closeSheet(); showToast(t('opgeslagen', lang)); }} />);

  return (
    <>
      <Txt style="title">{name}</Txt>
      <TextField label={t('naam', lang)} value={name} onChangeText={setName} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('per-jaar', lang)}</Txt>
        <AmountInput valueCents={yearlyCents} onChange={setYearlyCents} />
      </View>
      <FieldShell label={t('maand', lang)}>
        <Segmented options={MONTH_OPTIONS.map((id) => t(id, lang))} value={month} onChange={setMonth} />
      </FieldShell>
      <Card padded={false} style={{ marginTop: 16, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: color.paper, boxShadow: [] }}>
        <KvRow k={t('per-maand-opzij', lang)} v={<MoneyText cents={monthlyCents} size="m" />} />
        <Txt style="meta" color={color['ink-2']}>{t('automatisch-berekend-pas-aan-als-je-wilt', lang)}</Txt>
      </Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 8 }}>
        <Txt>{t('soort', lang)}</Txt>
        <View style={{ width: 200 }}>
          <Segmented options={KIND_OPTIONS.map((id) => t(id, lang))} value={kind} onChange={setKind} />
        </View>
      </View>
    </>
  );
}
