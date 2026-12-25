import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

// prototype/parts/areas/settings-screens.html JoinAsk (Screen/SharingJoin-Ask): the one question about an invite that was opened from
// outside. Cancel is the safe answer; nothing is made or sent before Join.
export function JoinAsk({ onJoin, onCancel }: { onJoin: () => void; onCancel: () => void }) {
  const lang = useSession((s) => s.lang);
  return (
    <>
      <EmptyState icon="users" title={t('join-this-household', lang)} text={t('only-go-on-when-you-know-whose-invite-this-is', lang)} paddingTop={72} />
      <Button label={t('join', lang)} variant="primary" onPress={onJoin} />
      <Button label={t('cancel', lang)} variant="secondary" style={{ marginTop: 12 }} onPress={onCancel} />
    </>
  );
}
