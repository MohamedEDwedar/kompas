import { useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { bankConfig, defaultAggregator } from '@/integrations/bank/registry';
import { SearchField } from '@/components/SearchField';
import { AspspPicker } from '@/components/AspspPicker';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useAspsps } from '@/hooks/settings/aspsps';
import { t, tr } from '@/i18n';
import { toBank, consentBody, bankLinked, opensInBrowser } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';
import { TextField } from '@/components/primitives/Field';
import { Button } from '@/components/Button';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { SectionHeader } from '@/components/SectionHeader';
import { useBankActions, useBankApp } from '@/hooks/useBankConnect';
import { log } from '@/lib/log';

// prototype/parts/4c-extra-screens.html:141-157, Screen/SettingsBankAdd.
export function BankAdd() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const openDialog = useOverlay((s) => s.openDialog);
  const closeDialog = useOverlay((s) => s.closeDialog);
  const toast = useOverlay((s) => s.showToast);
  // Demo: the prototype's toasts. Outside demo (Phase 5) the owner's Enable Banking application connects.
  const showToast = useActionToast();
  const demo = useSession((s) => s.demo);
  const { data: app } = useBankApp();
  const configured = app?.configured;
  const [editing, setEditing] = useState(false);
  const actions = useBankActions();
  const [query, setQuery] = useState('');
  // The setup fields are the aggregator's credentialSpec (Enable Banking: its application id and RSA key).
  const { fields, copy } = useMemo(() => defaultAggregator({}).credentialSpec, []);
  const [values, setValues] = useState<Record<string, string>>({});
  const setValue = (id: string, v: string) => setValues((s) => ({ ...s, [id]: v }));
  const [error, setError] = useState<string | null>(null);

  async function saveApp() {
    try {
      if (!demo) await actions.save(values); // demo: the prototype only toasts
      setError(null);
      setValues((s) => ({ ...s, ...Object.fromEntries(fields.filter((f) => f.secret).map((f) => [f.id, ''])) }));
      setEditing(false);
      toast(t('saved', lang));
    } catch (e) {
      log.warn('bank.app save failed', String(e));
      setError(t(String(e).includes('bad-key') || String(e).includes('401') ? 'key-not-accepted' : 'provider-not-reachable', lang));
    }
  }

  const appForm = (
    <>
      {fields.map((f) => (
        <TextField key={f.id} label={t(f.label, lang)} value={values[f.id] ?? ''} onChangeText={(v) => setValue(f.id, f.secret ? v : v.trim())} raw={f.secret} testID={f.testID}
          placeholder={editing && f.keepWhenEmpty ? t('paste-the-new-key-or-leave-empty-to-keep-the-sav', lang) : undefined} />
      ))}
      {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
    </>
  );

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
        { label: t('cancel', lang), variant: 'secondary', onPress: closeDialog },
        {
          label: t('continue', lang),
          variant: 'primary',
          onPress: () => {
            closeDialog();
            if (demo) {
              router.replace('/settings/sources/banks'); // a replace: back must not return to the finished add-bank form
              return showToast(bankLinked(bank.name, 1, lang));
            }
            // The consent opens in the browser; the bank's redirect lands on app/bank/callback.tsx.
            toast(opensInBrowser(bank.name, lang));
            return actions.connect({ name: bank.name, country: bank.country ?? 'NL' }).catch((e) => {
              log.error('bank.connect start failed', String(e));
              toast(t('connecting-failed-try-again', lang));
            });
          },
        },
      ],
    });
  }

  return (
    <View testID="screen-settings-bank-add" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('banks', lang), onPress: () => goBack(router, '/settings/sources/banks') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        {!demo && configured === false && (
          <View testID="bank-app-setup" style={{ marginBottom: 24 }}>
            <SectionHeader title={t(copy.title, lang)} marginTop={4} />
            <Txt style="meta" color={color['ink-2']}>{t(copy.help, lang)}</Txt>
            <LtrText style="meta" selectable testID="bank-redirect-url" textStyle={{ textAlign: 'left', marginTop: 8 }}>{bankConfig.redirectUrl}</LtrText>
            {appForm}
            <Button label={t('save', lang)} variant="primary" style={{ marginTop: 16 }} onPress={() => { void saveApp(); }} />
          </View>
        )}
        {/* Demo keeps its frame's values; real data shows the stored application. */}
        {(demo || configured === true) && !editing && (
          <View style={{ marginTop: 4 }} testID="bank-app-card"><List card>
            <ListRow two title={t(copy.cardTitle, lang)} tile={{ icon: 'lock', color: color.brand }}
              sub={tr(`Application ${demo ? '3f9a1c2e' : app?.appIdShort}… · key saved`, lang)}
              right={<Button label={t('edit', lang)} variant="text" onPress={() => { setValues(Object.fromEntries(fields.map((f) => [f.id, f === fields.find((x) => !x.secret) ? (app?.appId ?? '3f9a1c2e-7b4d-4a10-9c55-0e6d2b8f41aa') : '']))); setError(null); setEditing(true); }} />} />
          </List></View>
        )}
        {editing && (
          <View testID="bank-app-edit">
            {appForm}
            <Button label={t('save', lang)} variant="primary" style={{ marginTop: 16 }} onPress={() => { void saveApp(); }} />
            <Button label={t('cancel', lang)} variant="secondary" style={{ marginTop: 8 }} onPress={() => setEditing(false)} />
          </View>
        )}
        <Txt style="title" textStyle={{ marginTop: editing || demo || configured ? 20 : 4 }}>{t('choose-your-bank', lang)}</Txt>
        <View style={{ marginTop: 12 }}>
          <SearchField value={query} onChange={setQuery} placeholder={t('search-a-bank-in-the-netherlands', lang)} />
        </View>
        <View style={{ marginTop: 16 }}>
          <AspspPicker banks={filtered} onPick={pick} />
        </View>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>
          {t('the-list-comes-live-from-the-aggregator-a-new-ba', lang)}
        </Txt>
      </ScrollView>
    </View>
  );
}
