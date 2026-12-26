import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { List } from '../List';
import { ListRow } from '../ListRow';
import { useTheme, categoryColor } from '@/lib/theme';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';

// prototype/parts/areas/shell-sheets.html Sheet/Plus and Sheet/PlusPlan (Clarity C2). Appointment and Reminder or to-do open the
// item sheet (Clarity C4) as a new appointment or a new reminder; Fixed cost and Income open the existing editors over the screen the owner is on.
export function Plus() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { openSheet, closeSheet } = useOverlay();
  const rows = [
    { key: 'scan', label: t('scan-a-receipt', lang), icon: 'camera' as const, tile: color.brand, go: () => { closeSheet(); router.push('/scan'); } },
    { key: 'cash', label: t('cash-payment', lang), icon: 'cash' as const, tile: categoryColor(CATEGORY_KEY.income), go: () => openSheet('cash') },
    // 'vers' is the Appointment tile's --cat-vers in shell-sheets.html (not a taxonomy key).
    { key: 'appointment', label: t('appointment', lang), icon: 'calendar' as const, tile: categoryColor('vers'), go: () => openSheet('agenda-item', { kind: 'appointment' }) },
    { key: 'reminder', label: t('reminder-or-to-do', lang), icon: 'flag' as const, tile: categoryColor(CATEGORY_KEY.delivery), go: () => openSheet('agenda-item', { kind: 'reminder' }) },
    { key: 'plan', label: t('fixed-cost-or-income', lang), icon: 'bank' as const, tile: categoryColor(CATEGORY_KEY.housing), go: () => openSheet('plus-plan') },
    { key: 'afford', label: t('can-i-afford-it', lang), icon: 'scale' as const, tile: color.brand, go: () => openSheet('afford') },
  ];
  return (
    <>
      <Txt style="title">{t('add', lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        <List>
          {rows.map((r) => <ListRow key={r.key} title={r.label} tile={{ icon: r.icon, color: r.tile }} chevron onPress={r.go} />)}
        </List>
      </View>
    </>
  );
}

export function PlusPlan() {
  const lang = useSession((s) => s.lang);
  const openSheet = useOverlay((s) => s.openSheet);
  return (
    <>
      <Txt style="title">{t('add-to-your-plan', lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        <List>
          <ListRow two title={t('fixed-cost', lang)} sub={t('a-cost-that-repeats-like-rent', lang)} tile={{ icon: 'bank', color: categoryColor(CATEGORY_KEY.housing) }} chevron onPress={() => openSheet('candidate')} />
          <ListRow two title={t('income', lang)} sub={t('regular-money-in', lang)} tile={{ icon: 'cash', color: categoryColor(CATEGORY_KEY.income) }} chevron onPress={() => openSheet('income')} />
        </List>
      </View>
    </>
  );
}
