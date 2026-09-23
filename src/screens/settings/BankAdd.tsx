import { useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { SearchField } from '@/components/SearchField';
import { AspspPicker } from '@/components/AspspPicker';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useAspsps } from '@/hooks/useSettingsDemo';
import { t } from '@/i18n';
import { toBank, consentBody, bankLinked } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';

// prototype/parts/4c-extra-screens.html:141-157, Screen/SettingsBankAdd.
export function BankAdd() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { openDialog, closeDialog } = useOverlay();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const [query, setQuery] = useState('');

  const banks = useAspsps();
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
