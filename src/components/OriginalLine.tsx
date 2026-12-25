import { View } from 'react-native';
import { RowChevron } from './Icon';
import { Press } from './primitives/Pressable';
import { Txt } from './primitives/Txt';
import { t } from '@/i18n';
import { asWritten } from '@/lib/bidi';
import { useTheme } from '@/lib/theme';
import type { ShownText } from '@/services/translate/read';
import { useSession } from '@/state/session';

// prototype `OriginalLine` (UI spec §5.56): a received text in the language of the app, what was received small under it.
// Both wrap, so both can be read whole at any text size. `original`: the page shows only what was received.
export function OriginalLine({ shown, original, onPress, testID }: { shown: ShownText; original: boolean; onPress?: () => void; testID?: string }) {
  const { color, size } = useTheme();
  const lang = useSession((s) => s.lang);
  const got = shown.original === null ? null : asWritten(shown.original, lang);
  const body = (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.rule }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight="500">{got !== null && !original ? shown.text : got ?? asWritten(shown.text, lang)}</Txt>
        {got !== null && !original && <Txt style="meta" color={color['ink-2']} accessibilityLabel={`${t('as-received', lang)}: ${shown.original}`}>{got}</Txt>}
      </View>
      {onPress && <RowChevron />}
    </View>
  );
  return onPress ? <Press onPress={onPress} accessibilityRole="button">{body}</Press> : body;
}
