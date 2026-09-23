import { View } from 'react-native';
import { Brand } from './Brand';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';
import { t } from '@/i18n';

// prototype/parts/4c-extra-screens.html:201 `data-component="AboutLockup"`: column, centred, gap 12,
// padding 32 0 8 — Brand 72 with its shadow, the wordmark at 28px (only `.wordmark`'s font-size is
// overridden inline; its line-height 24 and letter-spacing -.02em carry over, giving -0.56 at 28px),
// then the tagline in meta/ink-2.
export function AboutLockup() {
  const { color } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: 12, paddingTop: 32, paddingBottom: 8 }}>
      <Brand size={72} shadow />
      <Txt weight="600" color={color.ink} textStyle={{ fontSize: 28, lineHeight: 24, letterSpacing: -0.56 }}>{t('kompas')}</Txt>
      <Txt style="meta" color={color['ink-2']}>{t('weet-wat-je-vandaag-kunt-uitgeven')}</Txt>
    </View>
  );
}
