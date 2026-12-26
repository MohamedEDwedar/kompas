import { CATEGORY_KEY } from '@/lib/categoryKeys';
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
import { t, trStored } from '@/i18n';
import { applyToEarlier, categorySaved } from '@/i18n/compose';
import { useSetCategory } from '@/hooks/useSetCategory';
import { useSetStoreCategory } from '@/hooks/useStoreWrites';
import { useActionToast } from '@/hooks/useActionToast';

// prototype/parts/5-sheets.html:83-113 Sheet/CategoryPicker — the real category picker (task-9-brief.md):
// every category in the data layer, grouped by kind, not the prototype's curated subset. Picking a row saves
// and closes immediately (prototype/parts/7-js.html pickCategory()) — there is no separate "Opslaan" button
// in the prototype's own markup, only the switch in the sticky bar.
//
// `onSelect` turns it into the pick mode of prototype sh-category-pick (5-sheets.html, decision 2026-09-23 in
// docs/DECISIONS.md), opened by "Change" on a fixed cost: the fixed costs' categories (§5.10), no "apply to earlier
// transactions" switch (nothing is recategorised), and the picked key goes back instead of being saved.
// `storeKey` (Winkels, stores spec §3.2 "Categorie wijzigen"): the category of a whole store — the store's rule becomes
// the owner's and every key of the store follows (useSetStoreCategory), so there is no "apply to earlier" switch.
// Opened with no props (the visual gate's bare route, CandidateEdit's "Wijzig") it starts on the
// prototype's Albert Heijn / Boodschappen / 14 in demo; outside demo nothing is preselected and the
// "apply to earlier" switch shows only for a real merchant.
export function CategoryPicker({ txId, storeKey, merchant: merchantProp, selectedKey: selectedKeyProp, applyCount: applyCountProp, onSelect }: {
  // The transaction being recategorised (TransactionDetail passes it); without it the pick is demo-only.
  txId?: number;
  storeKey?: string;
  merchant?: string;
  selectedKey?: string | null;
  applyCount?: number;
  onSelect?: (key: string, id: number, label: string) => void;
}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const merchant = merchantProp ?? (demo ? 'Albert Heijn' : null);
  const selectedKey = selectedKeyProp === undefined ? (demo ? CATEGORY_KEY.groceries : null) : selectedKeyProp;
  const applyCount = applyCountProp ?? (demo ? 14 : 0);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const hideToast = useOverlay((s) => s.hideToast);
  const toast = useOverlay((s) => s.showToast);
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const { data: categories } = useCategories();
  const setCategory = useSetCategory();
  const setStoreCategory = useSetStoreCategory();
  const [query, setQuery] = useState('');
  const [applyAll, setApplyAll] = useState(true);

  useSheetSticky(
    onSelect || storeKey || merchant == null ? null : <Switch value={applyAll} onChange={setApplyAll} label={applyToEarlier(applyCount, merchant, lang)} labelStyle="meta" />,
  );

  const groups = useMemo(() => {
    const rows = (categories ?? []).filter((c) => !query || trStored(c.label, lang).toLowerCase().includes(query.toLowerCase()));
    // Openstaand is a liability's instalments, never a fixed cost the owner picks.
    if (onSelect) return [{ title: t('fixed-costs', lang), rows: rows.filter((c) => c.kind === 'fixed' && c.key !== CATEGORY_KEY.outstanding) }];
    return [
      { title: t('variable', lang), rows: rows.filter((c) => c.kind === 'variable') },
      { title: t('fixed-costs', lang), rows: rows.filter((c) => c.kind === 'fixed') },
      { title: t('income-savings-transfer', lang), rows: rows.filter((c) => c.kind === 'income' || c.kind === 'savings' || c.kind === 'transfer') },
    ];
  }, [categories, query, lang, onSelect]);

  function pick(key: string, label: string, id: number) {
    if (onSelect) return onSelect(key, id, label);
    closeSheet();
    const categoryId = categories?.find((c) => c.key === key)?.id;
    if (storeKey) {
      if (demo || categoryId == null) return showToast(categorySaved(label, null, lang));
      setStoreCategory
        .mutateAsync({ storeKey, categoryId })
        .then(() => toast(categorySaved(label, null, lang)))
        .catch(() => toast(t('couldn-t-save-try-again', lang)));
      return;
    }
    // Outside demo with a real row the pick is saved; the toast then reports the earlier rows that followed.
    if (!demo && txId != null && categoryId != null) {
      setCategory
        .mutateAsync({ txId, categoryId, applyToEarlier: applyAll && merchant != null })
        .then(({ applied }) => toast(categorySaved(label, applyAll && merchant != null ? applied : null, lang)))
        .catch(() => toast(t('couldn-t-save-try-again', lang)));
      return;
    }
    showToast(categorySaved(label, applyAll && merchant != null ? applyCount : null, lang), { label: t('undo', lang), onPress: hideToast });
  }

  return (
    <>
      <Txt style="title">{t('category', lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        <SearchField value={query} onChange={setQuery} placeholder={t('search-category', lang)} />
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
                onPress={() => pick(c.key, c.label, c.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: c.key === selectedKey }}
                style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 }, i > 0 ? { borderTopWidth: 1, borderTopColor: color.rule } : undefined]}
              >
                <Txt>{trStored(c.label, lang)}</Txt>
                {c.key === selectedKey && <Icon name="check" color={color.brand} />}
              </Press>
            ))}
          </View>
        </View>
      ))}
    </>
  );
}

// sh-category-pick: the pick mode as its own sheet id. "Change" on a fixed cost (Sheet/Candidate) opens it; the visual gate's route gets the same props
// (state/overlay.ts).
export function CategoryPick({ selectedKey = null, onSelect }: { selectedKey?: string | null; onSelect: (key: string, id: number, label: string) => void }) {
  return <CategoryPicker selectedKey={selectedKey} onSelect={onSelect} />;
}
