import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { IconButton } from './IconButton';
import { t } from '@/i18n';

// prototype/parts/4-insights-settings.html:5 `data-component="CycleSelector"`: a `.kv` row with two
// icon buttons pulled -10 outward and the period label between. `.icon-btn` here has no `.chev`
// class/`data-dir`/`.back` ancestor, so the prototype's RTL mirror rule (1-head.html:129) does not
// apply to it — chev-l/chev-r keep pointing the same physical way in every language (previous/next
// in time, not a spatial "back"), so no scaleX mirroring is added here (unlike ScreenHeader's back
// chevron).
export function CycleSelector({ label, onPrev, onNext }: { label: string; onPrev: () => void; onNext: () => void }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32, marginTop: 4 }}>
      <View style={{ marginStart: -10 }}>
        <IconButton name="chev-l" onPress={onPrev} label={t('vorige-periode')} />
      </View>
      <Txt style="meta">{label}</Txt>
      <View style={{ marginEnd: -10 }}>
        <IconButton name="chev-r" onPress={onNext} label={t('volgende-periode')} />
      </View>
    </View>
  );
}
