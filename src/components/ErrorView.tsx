import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Button } from './Button';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

// prototype Screen/StartupError: the app's one error view, for a database that would not open (DbGate) and for a
// screen that crashed (the root ErrorBoundary). It reads only the session store, so it renders even when the
// providers above it never mounted. What failed is in the log; the owner gets the way out, not the stack.
export function ErrorView({ onRetry, testID = 'screen-startup-error' }: { onRetry: () => void; testID?: string }) {
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: color.paper, justifyContent: 'center', paddingHorizontal: space.screen, paddingBottom: 32 /* .screen.no-tabs .scroll */ }}>
      <Txt style="title">{t('something-went-wrong', lang)}</Txt>
      <Txt color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('kompas-ran-into-a-problem-your-data-is-still-on-', lang)}</Txt>
      <Button label={t('try-again', lang)} variant="primary" style={{ marginTop: 24 }} onPress={onRetry} />
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('if-it-keeps-happening-restart-the-app', lang)}</Txt>
    </View>
  );
}
