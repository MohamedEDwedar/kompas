import { useRouter } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Avatar } from '@/components/Avatar';
import { MoneyText } from '@/components/MoneyText';
import { SectionHeader } from '@/components/SectionHeader';
import { Chip } from '@/components/Chip';
import { Card } from '@/components/Card';
import { Button } from '@/components/Button';
import { KvRow } from '@/components/KvRow';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { SeenList } from '@/components/SeenList';
import { Sparkline } from '@/components/charts/Sparkline';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useFixedDetail } from '@/hooks/useFixedDetail';
import { t } from '@/i18n';

// prototype/parts/4b-extra-screens.html:188-209 Screen/PlanFixedDetail (Huur, the only commitment
// with a detail-screen reference so far).
export function PlanFixedDetail({ id }: { id: number }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { openSheet, openDialog, closeDialog, showToast } = useOverlay();
  const { data: model } = useFixedDetail(id);

  if (!model) return null;

  // "HW" (4b-extra-screens.html:191): the same language-independent literal as useTransaction.ts's
  // DETAIL_AVATAR_INITIALS['woningstichting'] ("Huur" -> "Rent" in en still shows "HW", per the
  // captured en reference) — kept inline since Huur is the only fixed-detail row wired up yet.
  const avatarInitials = 'HW';
  const chipStatus = model.status.tone; // always 'fine' (task-5-fix3.md item 5: "betaald" reuses the fine tone)

  return (
    <View testID="screen-plan-fixed-detail" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader
        back={{ label: t('vaste-lasten', lang), onPress: () => router.back() }}
        right={<Button label={t('bewerken', lang)} variant="text" onPress={() => openSheet('candidate')} />}
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 }}>
          <Avatar initials={avatarInitials} categoryKey={model.categoryKey} />
          <View>
            <Txt style="title">{model.label}</Txt>
            <Txt style="meta" color={color['ink-2']}>{model.meta}</Txt>
          </View>
        </View>

        <Card padded={false} style={{ marginTop: 16, paddingVertical: 12, paddingHorizontal: 16 }}>
          <KvRow k={t('bedrag', lang)} v={<MoneyText cents={model.amountCents} size="m" />} />
          <KvRow k={t('deze-periode', lang)} v={<Chip label={model.status.text} variant={chipStatus ? 'status' : 'default'} status={chipStatus} sm />} />
          <KvRow k={t('categorie', lang)} v={<Chip label={model.categoryLabel} variant="category" categoryKey={model.categoryKey} sm />} />
        </Card>

        <SectionHeader title={t('verloop', lang)} />
        <Card padded={false} style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
          {/* prototype/parts/7b-extra-js.html:39 spark(..., 340, 60, 'var(--cat-wonen)') — 340 is also
              the real content width here (412 screen − 2×20 space.screen − 2×16 card padding). */}
          <Sparkline points={model.series} width={340} height={60} color={categoryColor(model.categoryKey)} />
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{model.seriesCaption}</Txt>
        </Card>

        <SectionHeader title={t('contract', lang)} />
        <List card>
          {model.contract && (
            <ListRow
              tile={{ icon: 'file', color: categoryColor('contracten') }}
              title={model.contract.label}
              sub={model.contract.sub}
              chevron
              onPress={() => router.push('/plan/contracts')}
            />
          )}
        </List>

        <SectionHeader title={t('gezien', lang)} />
        <SeenList rows={model.history.map((h) => ({ date: h.date, cents: h.amountCents }))} />

        <Button
          label={t('niet-meer-actief', lang)}
          variant="text"
          color={color.over}
          padding={0}
          style={{ marginTop: 24, alignSelf: 'flex-start' }}
          onPress={() => openDialog('inactive', {
            title: t('huur-niet-meer-actief', lang),
            body: t('de-vaste-last-wordt-uit-je-plan-gehaald-eerdere-', lang),
            actions: [
              { label: t('annuleren', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
              { label: t('niet-meer-actief', lang), variant: 'danger', onPress: () => { closeDialog(); showToast(t('huur-op-niet-actief-gezet', lang)); } },
            ],
          })}
        />
      </ScrollView>
    </View>
  );
}
