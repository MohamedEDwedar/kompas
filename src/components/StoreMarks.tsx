import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { useTheme, categoryColor, tint, mix } from '@/lib/theme';
import { localizeText } from '@/i18n';
import { useSession } from '@/state/session';
import { storeColorKey } from '@/services/shopping/storeName';

// prototype 1-head.html `.sdot` (a store's 18 px badge at the head of a group) and `.avs` (the stores of a list as 22 px
// round badges overlapping by 8, each ringed in the sheet colour; the ring is a box-shadow there, so it takes no height). `name` is the store as shown; its colour follows it.
export function StoreDot({ name }: { name: string }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const c = categoryColor(storeColorKey(name));
  return (
    <View style={{ width: 18, height: 18, borderRadius: 6, backgroundColor: tint(c, 0.16), alignItems: 'center', justifyContent: 'center' }}>
      <Txt weight="600" color={mix(c, color.ink, 0.7)} textStyle={{ fontSize: 10, lineHeight: 10 }}>{localizeText(name.charAt(0).toUpperCase(), lang)}</Txt>
    </View>
  );
}

export function StoreAvatarStack({ names }: { names: string[] }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  return (
    <View style={{ flexDirection: 'row', marginHorizontal: -2 }}>
      {names.map((name, i) => {
        const c = categoryColor(storeColorKey(name));
        return (
          <View key={name} style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: color.sheet, alignItems: 'center', justifyContent: 'center', marginStart: i === 0 ? 0 : -12, marginVertical: -2 }}>
            <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: tint(c, 0.14), alignItems: 'center', justifyContent: 'center' }}>
              <Txt weight="600" color={mix(c, color.ink, 0.7)} textStyle={{ fontSize: 11, lineHeight: 11 }}>{localizeText(name.charAt(0).toUpperCase(), lang)}</Txt>
            </View>
          </View>
        );
      })}
    </View>
  );
}
