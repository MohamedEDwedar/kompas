import { useContext } from 'react';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { Avatar } from '@/components/Avatar';
import { Chip } from '@/components/Chip';
import { RowChevron } from '@/components/Icon';
import { MoneyText } from '@/components/MoneyText';
import { SectionHeader } from '@/components/SectionHeader';
import { List, ListSeparatorContext } from '@/components/List';
import { SeenList } from '@/components/SeenList';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useIncome, type IncomeModel } from '@/hooks/useIncome';
import { t } from '@/i18n';
import { formatDay } from '@/lib/dates';

// prototype/parts/4b-extra-screens.html:166-185 Screen/PlanIncome.
export function PlanIncome() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const { data: model } = useIncome();
  const frame = useSession((s) => (s.demo && s.state === 'nomonth' ? '-nomonth' : ''));

  if (!model) return null;

  return (
    <View testID={`screen-plan-income${frame}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('plan', lang), onPress: () => goBack(router, '/plan') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('income', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{model.meta}</Txt>

        <SectionHeader title={t('sources', lang)} link={{ label: t('add', lang), onPress: () => openSheet('income') }} />
        <List card>
          {model.sources.map((s) => (
            // The demo's rows open the frame's own sheet; the one without a month opens on itself (sh-income-nomonth).
            <IncomeRow key={s.id} s={s} onPress={() => openSheet('income', !s.edit || (demo && !s.monthUnknown) ? undefined : { edit: demo ? { ...s.edit, label: s.name } : s.edit })} />
          ))}
        </List>

        <SectionHeader title={t('seen', lang)} />
        <SeenList income rows={model.seen.map((r) => ({ date: formatDay(r.date, lang), cents: r.cents }))} />
      </ScrollView>
    </View>
  );
}

// `.row.two`. It draws its own separator (List.tsx ownsSeparator): the third line, a month nobody knows, makes the row outgrow its height, and then the rule adds 1 px.
const IncomeRow = Object.assign(function IncomeRow({ s, onPress }: { s: IncomeModel['sources'][number]; onPress: () => void }) {
  const lang = useSession((st) => st.lang);
  const { color, size } = useTheme();
  const separator = useContext(ListSeparatorContext);
  return (
    <Press onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%', ...(separator && { borderTopWidth: 1, borderTopColor: color.rule }) }}>
      {/* The primary source's avatar is the solid `.avatar.income`, the others are tinted in the income colour. */}
      <Avatar initials={s.initials} categoryKey={CATEGORY_KEY.income} income={s.primary} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt weight="500" numberOfLines={1} textStyle={{ flexShrink: 1 }}>{s.name}</Txt>
          {s.primary && <Chip label={t('payday', lang)} variant="status" status="fine" sm />}
        </View>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{s.meta}</Txt>
        {s.monthUnknown && <Txt weight="500" color={color.brand} textStyle={{ marginTop: 2, fontSize: 14, lineHeight: 20 }}>{t('month-unknown-edit', lang)}</Txt>}
      </View>
      <MoneyText cents={s.amountCents} size="m" sign="plus" color={s.amountMuted ? color['ink-2'] : undefined} />
      <RowChevron />
    </Press>
  );
}, { ownsSeparator: true as const });
