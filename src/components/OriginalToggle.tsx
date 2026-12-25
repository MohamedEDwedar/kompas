import { Button } from './Button';
import { t } from '@/i18n';
import { useSession } from '@/state/session';

// prototype `OriginalToggle` (UI spec §5.56): a text button in the header. "Original" shows only what was received on this
// page, "Translated" goes back. The page keeps it, not a setting.
export function OriginalToggle({ on, onPress }: { on: boolean; onPress: () => void }) {
  const lang = useSession((s) => s.lang);
  return <Button testID="original-toggle" label={t(on ? 'translated' : 'original', lang)} variant="text" onPress={onPress} />;
}
