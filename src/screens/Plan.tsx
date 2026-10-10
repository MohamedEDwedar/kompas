import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { TabScreen } from '@/components/TabScreen';
import { SectionHeader } from '@/components/SectionHeader';
import { EmptyState } from '@/components/EmptyState';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { Button } from '@/components/Button';
import { useOverlay } from '@/state/overlay';
import { usePlan, EMPTY_HUB_KEYS } from '@/hooks/usePlan';
import { t } from '@/i18n';

// prototype/parts/3-scan-plan.html's `.row .tile` colour: every "Je plan" row but Budgetten reads its
// colour from a `--cat-*` category token; Budgetten alone uses `--color-brand` (usePlan.ts's own
// colorKey:'brand'), which lives in `color`, not `category` — categoryColor()'s fallback would silently
// paint it 'overig' grey instead, so brand is special-cased here.
function tileColor(colorKey: string, brand: string) {
  return colorKey === 'brand' ? brand : categoryColor(colorKey);
}

// prototype/parts/3-scan-plan.html Screen/Plan + Screen/Plan-Empty (`state=empty`). Auto-record: detected fixed costs, income
// and contracts are in the plan already, so there is no "To confirm" section; "Your plan" comes first.
export function Plan() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const { color } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const { data: model } = usePlan();

  if (!model) return null;

  return (
    <TabScreen testID={state ? `screen-plan-${state}` : 'screen-plan'} title={t('plan', lang)}>
      {!model.empty && (
        <View style={{ marginTop: 12 }}>
          <Button label={t('can-i-afford-it', lang)} variant="secondary" icon="scale" onPress={() => openSheet('check')} />
        </View>
      )}
      {model.empty && (
        <EmptyState
          icon="upload"
          text={t('after-importing-i-will-find-your-fixed-costs-her', lang)}
          action={{ label: t('add-a-source', lang), onPress: () => router.push('/settings/sources') }}
          paddingTop={24}
          paddingBottom={24}
        />
      )}

      <SectionHeader title={t('your-plan', lang)} first={!model.empty} />
      <List card>
        {(model.empty ? model.rows.filter((r) => EMPTY_HUB_KEYS.includes(r.key)) : model.rows).map((r) => (
          <ListRow
            key={r.key}
            title={r.label}
            tile={{ icon: r.icon, color: tileColor(r.colorKey, color.brand) }}
            value={model.empty ? t('nothing-yet', lang) : r.value}
            chevron={!model.empty}
            onPress={model.empty ? undefined : () => router.push(r.route as Href)}
          />
        ))}
      </List>
    </TabScreen>
  );
}
