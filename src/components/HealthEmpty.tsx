import { useRouter } from 'expo-router';
import { EmptyState } from './EmptyState';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

// Why Savings' Health section has no figures (prototype Screen/PlanSavings-NoPayday, -Empty): one sentence and one button in the
// small EmptyState, 24 px under the heading's gap and 24 px above the end.
export function HealthEmpty({ reason }: { reason: 'payday' | 'data' }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const openSheet = useOverlay((s) => s.openSheet);
  const say = reason === 'payday'
    ? { text: t('set-your-payday-to-see-your-financial-health', lang), action: { label: t('set-your-payday', lang), onPress: () => openSheet('income') } }
    : { text: t('your-health-appears-after-your-first-bank-import', lang), action: { label: t('add-a-source', lang), onPress: () => router.push('/settings/sources') } };
  return <EmptyState icon="heart" {...say} paddingTop={24} paddingBottom={24} />;
}
