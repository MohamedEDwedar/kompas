import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Press } from '../primitives/Pressable';
import { Icon } from '../Icon';
import { SectionHeader } from '../SectionHeader';
import { SearchField } from '../SearchField';
import { Switch } from '../Switch';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useCategories } from '@/hooks/useCategories';
import { t, tr } from '@/i18n';
import { applyToEarlier, categorySaved } from '@/i18n/compose';

// prototype/parts/5-sheets.html:83-113 Sheet/CategoryPicker — the real category picker (task-9-brief.md):
// every category in the data layer, grouped by kind, not the prototype's curated subset (same call task 8
// made for Check's picker, see task-8-report.md's "Check's category picker" deviation). Picking a row saves
// and closes immediately (prototype/parts/7-js.html pickCategory()) — there is no separate "Opslaan" button
// in the prototype's own markup, only the switch in the sticky bar.
export function CategoryPicker({ merchant = 'Albert Heijn', selectedKey = 'boodschappen', applyCount = 14 }: {
  merchant?: string;
  selectedKey?: string;
  applyCount?: number;
}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet, showToast, hideToast } = useOverlay();
  const { data: categories } = useCategories();
  const [query, setQuery] = useState('');
  const [applyAll, setApplyAll] = useState(true);

  useSheetSticky(
    <Switch value={applyAll} onChange={setApplyAll} label={applyToEarlier(applyCount, merchant, lang)} labelStyle="meta" />,
  );

  const groups = useMemo(() => {
    const rows = (categories ?? []).filter((c) => !query || tr(c.label, lang).toLowerCase().includes(query.toLowerCase()));
    return [
      { title: t('variabel', lang), rows: rows.filter((c) => c.kind === 'variable') },
      { title: t('vaste-lasten', lang), rows: rows.filter((c) => c.kind === 'fixed') },
      { title: t('inkomen-sparen-overboeking', lang), rows: rows.filter((c) => c.kind === 'income' || c.kind === 'savings' || c.kind === 'transfer') },
    ];
  }, [categories, query, lang]);

  function pick(label: string) {
    closeSheet();
    showToast(categorySaved(label, applyAll ? applyCount : null, lang), { label: t('ongedaan-maken', lang), onPress: hideToast });
  }

  return (
    <>
      <Txt style="title">{t('categorie', lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        <SearchField value={query} onChange={setQuery} placeholder={t('zoek-categorie', lang)} />
      </View>
      {groups.map((g, gi) => g.rows.length > 0 && (
        <View key={g.title}>
          {/* 5-sheets.html:88: the first header carries an inline margin-top:20px (it is not the sheet
              body's first child, so .section-header:first-child's 8px never applied). */}
          <SectionHeader title={g.title} marginTop={gi === 0 ? 20 : undefined} />
          <View>
            {g.rows.map((c, i) => (
              <Press
                key={c.id}
                onPress={() => pick(c.label)}
                accessibilityRole="button"
                accessibilityState={{ selected: c.key === selectedKey }}
                style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 }, i > 0 ? { borderTopWidth: 1, borderTopColor: color.rule } : undefined]}
              >
                <Txt>{tr(c.label, lang)}</Txt>
                {c.key === selectedKey && <Icon name="check" size={20} color={color.brand} />}
              </Press>
            ))}
          </View>
        </View>
      ))}
    </>
  );
}
