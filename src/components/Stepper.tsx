import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import { Segmented } from './Segmented';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { localizeText, tr } from '@/i18n';

// prototype 1-head.html `.stepper` (data-component Stepper): a quantity with minus and plus (40 px brand-soft circles), and the
// unit as a 180 px segmented control at the end. Pieces step by 1, kilos and litres by a half.
export type Unit = 'pc' | 'kg' | 'l';
const UNITS: Unit[] = ['pc', 'kg', 'l'];
const LABEL: Record<Unit, string> = { pc: 'pc', kg: 'kg', l: 'L' };

export function Stepper({ qty, unit, onQty, onUnit }: { qty: number; unit: Unit | null; onQty: (q: number) => void; onUnit: (u: Unit) => void }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const step = unit === 'kg' || unit === 'l' ? 0.5 : 1;
  const min = step;
  const round = (n: number) => Math.round(n * 2) / 2;
  const button = (icon: 'minus' | 'plus', label: string, to: number) => (
    <Press onPress={() => onQty(Math.max(min, round(to)))} accessibilityRole="button" accessibilityLabel={label} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: color['brand-soft'], alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} color={color.brand} />
    </Press>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
      {button('minus', tr('Fewer', lang), qty - step)}
      <View style={{ minWidth: 32, alignItems: 'center' }}><Txt weight="600" textStyle={{ fontSize: 18, lineHeight: 24, writingDirection: 'ltr' }}>{localizeText(String(qty).replace('.', ','), lang)}</Txt></View>
      {button('plus', tr('More', lang), qty + step)}
      <View style={{ flex: 1 }} />
      <View style={{ width: 180 }}>
        <Segmented options={UNITS.map((u) => tr(LABEL[u], lang))} value={UNITS.indexOf(unit ?? 'pc')} onChange={(i) => { onUnit(UNITS[i]); if (UNITS[i] === 'pc') onQty(Math.max(1, Math.round(qty))); }} />
      </View>
    </View>
  );
}
