import { useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { SearchField } from '@/components/SearchField';
import { AspspPicker } from '@/components/AspspPicker';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { toBank, consentBody, bankLinked } from '@/i18n/compose';

// prototype/parts/4c-extra-screens.html:141-157, Screen/SettingsBankAdd. The seven demo ASPSPs and
// their tile colours are this screen's own fixture (the task-4-brief's own list) — no aggregator/ASPSP
// list exists yet in useSettingsDemo.ts, unlike Banks' real bankConnections.
function demoAspsps() {
  return [
    { id: 'abnamro', name: 'ABN AMRO', tileColor: '', linked: true },
    { id: 'ing', name: 'ING', tileColor: categoryColor('uiteten') },
    { id: 'rabobank', name: 'Rabobank', tileColor: categoryColor('vervoer') },
    { id: 'bunq', name: 'bunq', tileColor: categoryColor('vers') },
    { id: 'revolut', name: 'Revolut', tileColor: categoryColor('kleding') },
    { id: 'triodos', name: 'Triodos', tileColor: categoryColor('inkomen') },
    { id: 'asn', name: 'ASN Bank', tileColor: categoryColor('wonen') },
  ];
}

export function BankAdd() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { openDialog, closeDialog, showToast } = useOverlay();
  const [query, setQuery] = useState('');

  // ABN AMRO's tile is `--c:var(--color-brand)`, not a category colour — categoryColor() only maps
  // known category keys, so it's read from the theme directly instead of abusing an unrelated key.
  const banks = useMemo(() => demoAspsps().map((b) => (b.id === 'abnamro' ? { ...b, tileColor: color.brand } : b)), [color.brand]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? banks.filter((b) => b.name.toLowerCase().includes(q)) : banks;
  }, [banks, query]);

  function pick(id: string) {
    const bank = banks.find((b) => b.id === id);
    if (!bank) return;
    openDialog('consent', {
      title: toBank(bank.name, lang),
      body: consentBody(bank.name, lang),
      actions: [
        { label: t('annuleren', lang), variant: 'secondary', onPress: closeDialog },
        {
          label: t('doorgaan', lang),
          variant: 'primary',
          onPress: () => {
            closeDialog();
            router.replace('/settings/banks');
            showToast(bankLinked(bank.name, 1, lang));
          },
        },
      ],
    });
  }

  return (
    <View testID="screen-settings-bank-add" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('banken', lang), onPress: () => router.push('/settings/banks') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('kies-je-bank', lang)}</Txt>
        <View style={{ marginTop: 12 }}>
          <SearchField value={query} onChange={setQuery} placeholder={t('zoek-een-bank-in-nederland', lang)} />
        </View>
        <View style={{ marginTop: 16 }}>
          <AspspPicker banks={filtered} onPick={pick} />
        </View>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>
          {t('lijst-komt-live-van-de-aggregator-een-nieuwe-ban', lang)}
        </Txt>
      </ScrollView>
    </View>
  );
}
