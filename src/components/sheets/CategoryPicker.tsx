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
// every category in the data layer, grouped by kind, not the prototype's curated subset (same call task 8
// made for Check's picker, see task-8-report.md's "Check's category picker" deviation). Picking a row saves
// and closes immediately (prototype/parts/7-js.html pickCategory()) — there is no separate "Opslaan" button
// in the prototype's own markup, only the switch in the sticky bar.
//
// `onSelect` turns it into the pick mode of prototype sh-category-pick (5-sheets.html, decision 2026-09-23 in
// docs/DECISIONS.md): Check's "Categorie (optioneel)" field opens it. It lists the variable categories after
// a "—" (no category) row, has no "apply to earlier transactions" switch (nothing is recategorised), and
// hands the picked key (null for "—") back instead of saving and toasting.
// `storeKey` (Winkels, stores spec §3.2 "Categorie wijzigen"): the category of a whole store — the store's rule becomes
// the owner's and every key of the store follows (useSetStoreCategory), so there is no "apply to earlier" switch.
// Opened with no props (the visual gate's bare route, CandidateEdit's "Wijzig") it starts on the
// prototype's Albert Heijn / Boodschappen / 14 in demo; outside demo nothing is preselected and the
// "apply to earlier" switch shows only for a real merchant.
export function CategoryPicker({ txId, storeKey, merchant: merchantProp, selectedKey: selectedKeyProp, applyCount: applyCountProp, onSelect, group = 'variable' }: {
  // The transaction being recategorised (TransactionDetail passes it); without it the pick is demo-only.
  txId?: number;
  storeKey?: string;
  merchant?: string;
  selectedKey?: string | null;
  applyCount?: number;
  // Pick mode's list: Check's variable categories (with "—"), a candidate's fixed-cost ones (§5.10), or both (Default share).
  group?: 'variable' | 'fixed' | 'spending';
  onSelect?: (key: string | null, id?: number, label?: string) => void;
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
    const variable = { title: t('variable', lang), rows: rows.filter((c) => c.kind === 'variable') };
    // Openstaand is a liability's instalments, never a fixed cost the owner picks.
    const fixed = { title: t('fixed-costs', lang), rows: rows.filter((c) => c.kind === 'fixed' && c.key !== CATEGORY_KEY.outstanding) };
    if (onSelect && group === 'fixed') return [fixed];
    if (onSelect && group === 'spending') return [variable, fixed];
    if (onSelect) return [variable];
    return [
      variable,
      { title: t('fixed-costs', lang), rows: rows.filter((c) => c.kind === 'fixed') },
      { title: t('income-savings-transfer', lang), rows: rows.filter((c) => c.kind === 'income' || c.kind === 'savings' || c.kind === 'transfer') },
    ];
  }, [categories, query, lang, onSelect, group]);

  function pick(key: string | null, label: string, id?: number) {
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
      {groups.map((g, gi) => (g.rows.length > 0 || (onSelect && gi === 0)) && (
        <View key={g.title}>
          {/* 5-sheets.html:88: the first header carries an inline margin-top:20px (it is not the sheet
              body's first child, so .section-header:first-child's 8px never applied). */}
          <SectionHeader title={g.title} marginTop={gi === 0 ? 20 : undefined} />
          <View>
            {/* Pick mode's first row, "—" (no category; sh-category-pick). It stays when a search matches no
                category, so the field can always be cleared. */}
            {onSelect && group === 'variable' && gi === 0 && (
              <Press
                onPress={() => pick(null, '')}
                accessibilityRole="button"
                accessibilityState={{ selected: selectedKey == null }}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 }}
              >
                <Txt>{'—'}</Txt>
                {selectedKey == null && <Icon name="check" color={color.brand} />}
              </Press>
            )}
            {g.rows.map((c, i) => (
              <Press
                key={c.id}
                onPress={() => pick(c.key, c.label, c.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: c.key === selectedKey }}
                style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 }, i > 0 || (onSelect && group === 'variable' && gi === 0) ? { borderTopWidth: 1, borderTopColor: color.rule } : undefined]}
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

// sh-category-pick: the pick mode as its own sheet id, so the visual gate (`?sheet=sh-category-pick`) and Check
// open the same thing. Check passes its own onSelect (reopen Check with the key and the typed amount); on its
// own it starts on the prototype's default, Kleding, and a pick reopens Check with it.
export function CategoryPick({ selectedKey, onSelect, group }: { selectedKey?: string | null; onSelect?: (key: string | null, id?: number, label?: string) => void; group?: 'variable' | 'fixed' | 'spending' }) {
  const openSheet = useOverlay((s) => s.openSheet);
  const demo = useSession((s) => s.demo);
  return <CategoryPicker group={group} selectedKey={selectedKey === undefined ? (demo ? CATEGORY_KEY.clothing : null) : selectedKey} onSelect={onSelect ?? ((key) => openSheet('check', { categoryKey: key }, true))} />;
}
