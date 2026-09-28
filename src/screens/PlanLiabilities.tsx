import { useRouter, type Href } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { RowChevron } from '@/components/Icon';
import { Avatar } from '@/components/Avatar';
import { Chip } from '@/components/Chip';
import { MoneyText } from '@/components/MoneyText';
import { LiabilityCard } from '@/components/LiabilityCard';
import { SectionHeader } from '@/components/SectionHeader';
import { ListRow } from '@/components/ListRow';
import { List } from '@/components/List';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useLiabilities, type LiabilityPurchaseModel } from '@/hooks/useLiabilities';
import { t } from '@/i18n';

// prototype/parts/4b-extra-screens.html:226-228 `.row.two` — chip sits inline in `l1` next to the name
// (ListRow's `title` is a bare string), and only bol.com's row is a real link, so this is a local row.
function PurchaseRow({ p, onPress }: { p: LiabilityPurchaseModel; onPress?: () => void }) {
  const { color, size } = useTheme();
  const lang = useSession((s) => s.lang);
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }}>
      <Avatar initials={p.initials} categoryKey={p.categoryKey} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt weight="500" numberOfLines={1} textStyle={{ flexShrink: 1 }}>{p.name}</Txt>
          {p.chip === 'e-mail' && <Chip label={t('e-mail', lang)} sm />}
          {p.chip === 'unknown' && <Chip label="?" sm />}
        </View>
        {/* prototype/parts/1-head.html:222 `.row .main .l2{flex-wrap:wrap}` — wraps to a second line
            rather than truncating (`.row.two`'s 64px min-height already allows for it). */}
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{p.note}</Txt>
      </View>
      <MoneyText cents={p.amountCents} size="m" />
      <RowChevron />
    </View>
  );
  return onPress ? <Press onPress={onPress} style={{ width: '100%' }}>{body}</Press> : body;
}

export function PlanLiabilities() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { openSheet } = useOverlay();
  const demo = useSession((s) => s.demo);
  const { data: model } = useLiabilities();

  if (!model) return null;

  return (
    <View testID="screen-plan-liabilities" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('plan', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('outstanding', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{model.meta}</Txt>

        {model.liabilities.map((l) => (
          <LiabilityCard
            key={l.id}
            name={l.label}
            initials={l.initials}
            sourcesLabel={l.sourcesLabel}
            outstandingCents={l.outstandingCents}
            next={l.next}
            last={l.last}
            onAdjust={() => openSheet('liability', demo ? undefined : l.edit)}
            onAddPurchase={() => openSheet('purchase')}
          />
        ))}

        <SectionHeader title={t('purchases', lang)} />
        <List card>
          {model.purchases.map((p, i) => (
            <PurchaseRow key={i} p={p} onPress={p.route ? () => router.push(p.route as Href) : p.assign ? () => openSheet('purchase-assign', p.assign!) : undefined} />
          ))}
        </List>

        <SectionHeader title={t('other-providers', lang)} />
        <List card>
          <ListRow
            title={t('riverty-in3', lang)}
            sub={t('recognised-via-e-mail-once-connected', lang)}
            tile={{ icon: 'chat', color: categoryColor('verzekeringen') }}
            right={
              <Press onPress={() => router.push('/settings/mail')}>
                <Txt weight="500" color={color.brand}>{t('connect-e-mail', lang)}</Txt>
              </Press>
            }
          />
          <ListRow
            title={t('ics-credit-card', lang)}
            sub={t('import-monthly-statement', lang)}
            tile={{ icon: 'upload', color: categoryColor('overig') }}
            chevron
            onPress={() => router.push('/settings/import')}
          />
        </List>
      </ScrollView>
    </View>
  );
}
