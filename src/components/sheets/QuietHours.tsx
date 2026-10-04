import { useState } from 'react';
import { Txt } from '../primitives/Txt';
import { TextField } from '../primitives/Field';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useNotificationSettings } from '@/hooks/settings/notifications';
import { useSettingWrite } from '@/hooks/useSettingWrite';
import { t } from '@/i18n';

// prototype/parts/5b-extra-sheets.html:108-116, Sheet/QuietHours.
export function QuietHours() {
  const model = useNotificationSettings();
  return model ? <QuietHoursForm quiet={model.quiet} /> : null;
}

function QuietHoursForm({ quiet }: { quiet: { from: string; to: string } }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const showToast = useOverlay((s) => s.showToast);
  const write = useSettingWrite();
  const [from, setFrom] = useState(quiet.from);
  const [to, setTo] = useState(quiet.to);

  useSheetSticky(
    <Button
      label={t('save', lang)}
      variant="primary"
      onPress={() => {
        void write('notifications.quiet', { from, to }, { reschedule: true }); // Phase 6a: quiet hours move the schedule
        closeSheet();
        showToast(t('saved', lang));
      }}
    />
  );

  return (
    <>
      <Txt style="title">{t('quiet-hours', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('no-notifications-except-at-risk-and-bank-connect', lang)}</Txt>
      <TextField label={t('from', lang)} value={from} onChangeText={setFrom} ltr />
      <TextField label={t('until', lang)} value={to} onChangeText={setTo} ltr />
    </>
  );
}
