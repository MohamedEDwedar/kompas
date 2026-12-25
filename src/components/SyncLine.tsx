import { View } from 'react-native';
import { Button } from './Button';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import type { SyncLineView } from '@/hooks/useSyncLine';
import { t } from '@/i18n';

// prototype/parts/7b-extra-js.html SyncLine (Clarity C8): one quiet line that says whether the other phone has what this one shared (hooks/useSyncLine.ts). Changes that wait here have
// Send, which opens the sheet; nothing leaves the phone by looking.
export function SyncLine({ line }: { line: SyncLineView | null }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  if (!line) return null;
  return (
    <View testID="sync-line" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44, marginTop: 4, marginHorizontal: 4 }}>
      <Txt style="meta" color={color['ink-2']} textStyle={{ flexShrink: 1 }}>{line.text}</Txt>
      {line.send && <Button label={t('send', lang)} variant="text" padding={0} height={44} onPress={() => openSheet('share-send')} />}
      {line.end && <Txt style="small" color={color['ink-2']} textStyle={{ flexShrink: 1, textAlign: 'right' }}>{line.end}</Txt>}
    </View>
  );
}
