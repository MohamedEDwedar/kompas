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
import { toBank, consentBody, bankLinked, opensInBrowser } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';
import { TextField } from '@/components/primitives/Field';
import { Button } from '@/components/Button';
import { SectionHeader } from '@/components/SectionHeader';
import { useBankActions, useBankApp } from '@/hooks/useBankConnect';
import { log } from '@/lib/log';

// prototype/parts/4c-extra-screens.html:141-157, Screen/SettingsBankAdd.
export function BankAdd() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { openDialog, closeDialog, showToast: toast } = useOverlay();
  // Demo: the prototype's toasts. Outside demo (Phase 5) the owner's Enable Banking application connects.
  const showToast = useActionToast();
  const demo = useSession((s) => s.demo);
  const { data: configured } = useBankApp();
  const actions = useBankActions();
  const [query, setQuery] = useState('');
  const [appId, setAppId] = useState('');
  const [pem, setPem] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function saveApp() {
    try {
      await actions.save(appId, pem);
      setError(null);
      toast(t('opgeslagen', lang));
    } catch (e) {
      log.warn('bank.app save failed', String(e));
      setError(t(String(e).includes('bad-key') || String(e).includes('401') ? 'sleutel-niet-geaccepteerd' : 'aanbieder-niet-bereikbaar', lang));
    }
  }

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
            if (demo) {
              router.replace('/settings/banks');
              return showToast(bankLinked(bank.name, 1, lang));
            }
            // The consent opens in the browser; the bank's redirect lands on app/bank/callback.tsx.
            toast(opensInBrowser(bank.name, lang));
            return actions.connect({ name: bank.name, country: bank.country ?? 'NL' }).catch((e) => {
              log.error('bank.connect start failed', String(e));
              toast(t('koppelen-mislukt-probeer-het-opnieuw', lang));
            });
          },
        },
      ],
    });
  }

  return (
    <View testID="screen-settings-bank-add" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('banken', lang), onPress: () => router.push('/settings/banks') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        {!demo && configured === false && (
          <View testID="bank-app-setup" style={{ marginBottom: 24 }}>
            <SectionHeader title={t('enable-banking-instellen', lang)} marginTop={4} />
            <Txt style="meta" color={color['ink-2']}>{t('maak-bij-enable-banking-een-applicatie-met-kompa', lang)}</Txt>
            <TextField label={t('applicatie-id', lang)} value={appId} onChangeText={setAppId} />
            <TextField label={t('priv-sleutel-pem', lang)} value={pem} onChangeText={setPem} />
            {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
            <Button label={t('opslaan', lang)} variant="primary" style={{ marginTop: 16 }} onPress={() => { void saveApp(); }} />
          </View>
        )}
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
