import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useContext, useState } from 'react';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { RowChevron } from '@/components/Icon';
import { Tile } from '@/components/Tile';
import { Chip } from '@/components/Chip';
import { Button } from '@/components/Button';
import { List, ListSeparatorContext } from '@/components/List';
import { SectionHeader } from '@/components/SectionHeader';
import { StoreSuggestion } from '@/components/StoreSuggestion';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useContracts, type ContractModel } from '@/hooks/useContracts';
import { useDismissContractSuggestion } from '@/hooks/usePlanWrites';
import { log } from '@/lib/log';
import type { IconName } from '@/components/icons.gen';
import { t } from '@/i18n';

// Screen/PlanContracts' row Tile (icon + category colour), keyed by the fixture's own `contracts.kind`
// vocabulary (task-5-fix1.md ruling R4's Soort chips) — one entry per kind since each of the demo's five
// contracts has a distinct kind; matches prototype/parts/4b-extra-screens.html:241-245's literal icons.
const CONTRACT_TILE: Record<string, { icon: IconName; category: string }> = {
  energie: { icon: 'zap', category: 'potjes' },
  zorg: { icon: 'shield', category: CATEGORY_KEY.insurance },
  telefoon: { icon: 'chat', category: CATEGORY_KEY.subscriptions },
  internet: { icon: 'globe', category: CATEGORY_KEY.subscriptions },
  verzekering: { icon: 'shield', category: CATEGORY_KEY.transport },
};

// prototype/parts/4b-extra-screens.html:241-245 `.row.two` — the "loopt af" chip sits inline in `l1`
// next to the name (ListRow's `title` is a bare string), so this is a local row.
// It draws its own `.list > * + *` border (List.tsx ownsSeparator): a two-line row is then 83px, as in the prototype.
const ContractRow = Object.assign(function ContractRow({ c, onPress }: { c: ContractModel; onPress: () => void }) {
  const { color, size } = useTheme();
  const separator = useContext(ListSeparatorContext);
  const tile = CONTRACT_TILE[c.kind] ?? { icon: 'file' as IconName, category: 'contracten' };
  return (
    <Press onPress={onPress} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }, separator && { borderTopWidth: 1, borderTopColor: color.rule }]}>
      <Tile icon={tile.icon} color={categoryColor(tile.category)} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt weight="500" numberOfLines={1} textStyle={{ flexShrink: 1 }}>{c.label}</Txt>
          {c.endingChip && <Chip label={c.endingChip} variant="status" status="tight" sm />}
        </View>
        {/* prototype/parts/1-head.html:222 `.row .main .l2{flex-wrap:wrap}` — the per-maand + notice/end
            text wraps onto a second line rather than truncating (`.row.two`'s 64px min-height already
            allows for it). */}
        {!!c.meta && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{c.meta}</Txt>}
      </View>
      <RowChevron />
    </Press>
  );
}, { ownsSeparator: true as const });

export function PlanContracts() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const demo = useSession((s) => s.demo);
  const { data: model } = useContracts();
  const dismiss = useDismissContractSuggestion();
  const [gone, setGone] = useState<string[]>([]); // dismissed this visit (the demo stores nothing)

  if (!model) return null;
  const suggestions = model.suggestions.filter((s) => !gone.includes(s.key));

  return (
    <View testID="screen-plan-contracts" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('plan', lang), onPress: () => goBack(router, '/plan') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('contracts', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{model.meta}</Txt>
        <View style={{ marginTop: 16 }}>
          <List card>
            {model.contracts.map((c) => (
              <ContractRow key={c.id} c={c} onPress={() => openSheet('contract', c.edit ? { edit: c.edit } : undefined)} />
            ))}
          </List>
        </View>
        <Button label={t('add-contract', lang)} variant="secondary" style={{ marginTop: 20 }} onPress={() => openSheet('contract')} />
        {suggestions.length > 0 && (
          <>
            <SectionHeader title={t('suggested', lang)} />
            <Txt style="meta" color={color['ink-2']}>{t('these-fixed-costs-look-like-a-contract-add-the-e', lang)}</Txt>
            {suggestions.map((s) => (
              <StoreSuggestion
                key={s.key}
                question={s.question}
                meta={s.meta}
                yes={t('add', lang)}
                no={t('not-a-contract', lang)}
                onAnswer={(add) => {
                  if (add) return openSheet('contract', { prefill: s.prefill });
                  setGone([...gone, s.key]);
                  if (!demo) dismiss.mutateAsync(s.key).catch((e) => log.error('plan.contract dismiss failed', String(e)));
                }}
              />
            ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}
