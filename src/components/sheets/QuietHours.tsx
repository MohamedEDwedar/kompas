import { useState } from 'react';
import { Txt } from '../primitives/Txt';
import { Field } from '../Field';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useNotificationSettings } from '@/hooks/useSettingsDemo';
import { getDb } from '@/data/db';
import { setSetting } from '@/data/repos/settings';
import { t } from '@/i18n';

// prototype/parts/5b-extra-sheets.html:108-116, Sheet/QuietHours.
export function QuietHours() {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const model = useNotificationSettings();
  const [from, setFrom] = useState(model.quiet.from);
  const [to, setTo] = useState(model.quiet.to);

  useSheetSticky(
    <Button
      label={t('opslaan', lang)}
      variant="primary"
      onPress={() => {
        void setSetting(getDb(), 'notifications.quiet', { from, to });
        closeSheet();
        showToast(t('opgeslagen', lang));
      }}
    />
  );

  return (
    <>
      <Txt style="title">{t('stille-uren', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('geen-meldingen-behalve-komt-in-de-knel-en-bankko', lang)}</Txt>
      <Field label={t('van', lang)} value={from} onChange={setFrom} ltr />
      <Field label={t('tot', lang)} value={to} onChange={setTo} ltr />
    </>
  );
}
