import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Txt } from '../primitives/Txt';
import { Field } from '../Field';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { requestReschedule } from '@/services/notifications/Scheduler';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useNotificationSettings } from '@/hooks/useSettingsDemo';
import { getDb } from '@/data/db';
import { setSetting } from '@/data/repos/settings';
import { t } from '@/i18n';
import { invalidate } from '@/hooks/queryKeys';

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
  const queryClient = useQueryClient();
  const [from, setFrom] = useState(quiet.from);
  const [to, setTo] = useState(quiet.to);

  useSheetSticky(
    <Button
      label={t('save', lang)}
      variant="primary"
      onPress={() => {
        void setSetting(getDb(), 'notifications.quiet', { from, to }).then(() => {
          void invalidate(queryClient, 'settings');
          if (!useSession.getState().demo) requestReschedule(getDb); // Phase 6a: quiet hours move the schedule
        });
        closeSheet();
        showToast(t('saved', lang));
      }}
    />
  );

  return (
    <>
      <Txt style="title">{t('quiet-hours', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('no-notifications-except-at-risk-and-bank-connect', lang)}</Txt>
      <Field label={t('from', lang)} value={from} onChange={setFrom} ltr />
      <Field label={t('until', lang)} value={to} onChange={setTo} ltr />
    </>
  );
}
