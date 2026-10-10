import { useRouter, type Href } from 'expo-router';
import { TabScreen } from '@/components/TabScreen';
import { SectionHeader } from '@/components/SectionHeader';
import { EmptyState } from '@/components/EmptyState';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { usePlan } from '@/hooks/usePlan';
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
  const { data: model } = usePlan();

  if (!model) return null;

  return (
    <TabScreen testID={state ? `screen-plan-${state}` : 'screen-plan'} title={t('plan', lang)}>
      {model.empty && (
        <EmptyState
          icon="upload"
          text={t('after-importing-i-will-find-your-fixed-costs-her', lang)}
          action={{ label: t('import-camt', lang), onPress: () => router.push('/settings/sources/import') }}
          paddingTop={24}
          paddingBottom={24}
        />
      )}

      <SectionHeader title={t('your-plan', lang)} first={!model.empty} />
      <List card>
        {(model.empty ? model.rows.slice(0, 5) : model.rows).map((r) => (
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
