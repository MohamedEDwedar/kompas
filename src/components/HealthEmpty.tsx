import { useRouter } from 'expo-router';
import { EmptyState } from './EmptyState';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

// prototype/parts/4-insights-settings.html `Screen/InsightsHealth-NoPayday` and `-Empty`: one sentence and one button.
// `screen`: the whole body of the Health screen; otherwise the Insights card's slot.
export function HealthEmpty({ reason, screen }: { reason: 'payday' | 'data'; screen?: boolean }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const openSheet = useOverlay((s) => s.openSheet);
  return reason === 'payday'
    ? <EmptyState icon="heart" text={t('set-your-payday-to-see-your-financial-health', lang)} action={{ label: t('set-your-payday', lang), onPress: () => openSheet('income') }} screen={screen} />
    : <EmptyState icon="heart" text={t('your-health-appears-after-your-first-bank-import', lang)} action={{ label: t('import-bank-statement', lang), onPress: () => router.push('/settings/sources/import') }} screen={screen} />;
}
