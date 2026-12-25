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
import { usePlan, EMPTY_HUB_KEYS, type PlanHubModel } from '@/hooks/usePlan';
import { useDue } from '@/hooks/useDue';
import { useToday } from '@/hooks/useToday';
import { useBalanceLine } from '@/hooks/useBalanceLine';
import { t } from '@/i18n';
import { thisPeriod } from '@/i18n/compose';
import { formatCents } from '@/lib/money';

// The prototype's `.row .tile` colour: every "Your plan" row but Left to spend and Budgets reads its
// colour from a `--cat-*` category token; those two use `--color-brand` (usePlan.ts's own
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
  const { data: due } = useDue();
  const { data: today } = useToday();
  const { line } = useBalanceLine();

  if (!model) return null;

  type Row = PlanHubModel['rows'][number];
  // The frame's own order: the empty hub has Savings before Budgets.
  const rows = model.empty ? EMPTY_HUB_KEYS.flatMap((k) => model.rows.filter((r) => r.key === k)) : model.rows;
  // Three rows show another screen's figure, from that screen's own read. Without a payday, or while Today is in its first run and shows its checklist, there is no
  // Left to spend: a dash, with nothing to explain.
  const hero = today?.setup ? null : today?.hero;
  function valueFor(r: Row): string {
    if (r.key === 'left') return hero ? formatCents(hero.safeCents, { lang }) : today ? '—' : '';
    if (r.key === 'due') return due ? thisPeriod(formatCents(due.periodDueCents, { lang, whole: true }), lang) : '';
    if (r.key === 'shared') return line && line.kind !== 'net' ? line.text : ''; // several balances have no one name: Plan → Shared lists them
    return r.value;
  }
  function opens(r: Row): (() => void) | undefined {
    if (model!.empty) return undefined;
    if (r.key === 'left') return today && !hero ? undefined : () => openSheet('explain', { kind: 'left' });
    return () => router.push(r.route as Href);
  }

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
          paddingTop={32} // the frame's margin of 8 and padding of 24
          paddingBottom={24}
        />
      )}

      <SectionHeader title={t('your-plan', lang)} />
      <List card>
        {rows.map((r) => (
          <ListRow
            key={r.key}
            wrap
            title={r.label}
            tile={{ icon: r.icon, color: tileColor(r.colorKey, color.brand) }}
            value={model.empty ? t('nothing-yet', lang) : valueFor(r)}
            chevron={!!opens(r)}
            onPress={opens(r)}
          />
        ))}
      </List>
    </TabScreen>
  );
}
