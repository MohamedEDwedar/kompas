import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField } from '../primitives/Field';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { List } from '../List';
import { PickRow } from '../PickRow';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { endDateText, parseEndDate } from '@/lib/parseDay';
import { customRange, type PeriodSel } from '@/engine/period';
import { useResolvedPeriod } from '@/hooks/useResolvedPeriod';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

// prototype Sheet/Period: this and last period, the earlier ones as chips, or any two days. A period closes the
// sheet at once; Apply takes the two days. The periods and their names are the hook's.
export function Period() {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const now = useClock();
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const { periods, sel, set } = useResolvedPeriod();
  // In demo the fields hold the frame's own two days.
  const [from, setFrom] = useState(() => (sel.kind === 'range' ? endDateText(sel.from) : demo ? endDateText('2026-09-01') : ''));
  const [to, setTo] = useState(() => (sel.kind === 'range' ? endDateText(sel.to) : demo ? endDateText('2026-09-12') : ''));
  const a = parseEndDate(from), b = parseEndDate(to);
  // A field that was left with something in it that is not a date, said as the app's other typed-date sheets say it. While
  // it is typed nothing is said: the first digit is no date yet.
  const [left, setLeft] = useState({ from: false, to: false });
  const unread = (left.from && !!from.trim() && !a) || (left.to && !!to.trim() && !b);
  const typed = (key: 'from' | 'to', set: (v: string) => void) => ({
    onChangeText: (v: string) => { setLeft((x) => ({ ...x, [key]: false })); set(v); },
    onBlur: () => setLeft((x) => ({ ...x, [key]: true })),
  });
  const field = { placeholder: t('pick-a-date', lang), ltr: true, keyboardType: 'numbers-and-punctuation' as const };
  const pick = (next: PeriodSel) => { set(next); closeSheet(); };
  const chosen = (s: PeriodSel) => sel.kind === 'cycle' && s.kind === 'cycle' && s.offset === sel.offset;

  useSheetSticky(<Button label={t('apply', lang)} disabled={!a || !b} onPress={() => { if (a && b) pick(customRange(a, b, amsterdamDay(now), true)); }} />);

  const names = [t('this-period', lang), t('last-period', lang)];
  const earlier = periods.slice(2);
  return (
    <>
      <Txt style="title">{t('choose-a-period', lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        <List>
          {periods.slice(0, 2).map((p, i) => (
            <PickRow key={names[i]} testID={`period-${i}`} selected={chosen(p.sel)} onPress={() => pick(p.sel)}
              title={<Txt weight="500" color={chosen(p.sel) ? color.brand : color.ink}>{names[i]}</Txt>} sub={p.label} />
          ))}
        </List>
      </View>
      {earlier.length > 0 && (
        <>
          <Txt style="section" textStyle={{ marginTop: 20, marginBottom: 10 }}>{t('earlier-periods', lang)}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {earlier.map((p) => <Chip key={p.label} variant="filter" label={p.label} pressed={chosen(p.sel)} onPress={() => pick(p.sel)} />)}
          </View>
        </>
      )}
      <Txt style="section" textStyle={{ marginTop: 20 }}>{t('custom-range', lang)}</Txt>
      {/* FieldShell brings 16 px above its label; the frame has 8. */}
      <View style={{ flexDirection: 'row', gap: 12, marginTop: -8 }}>
        <View style={{ flex: 1, minWidth: 0 }}><TextField label={t('from', lang)} value={from} {...typed('from', setFrom)} {...field} /></View>
        <View style={{ flex: 1, minWidth: 0 }}><TextField label={t('to-2', lang)} value={to} {...typed('to', setTo)} {...field} /></View>
      </View>
      {unread && <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{t('enter-a-date-like-1-3-2027', lang)}</Txt>}
    </>
  );
}
