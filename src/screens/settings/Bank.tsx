import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { NotFound } from '@/components/NotFound';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { Press } from '@/components/primitives/Pressable';
import { StatusCard } from '@/components/StatusCard';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { Chip } from '@/components/Chip';
import { Button } from '@/components/Button';
import { useTheme } from '@/lib/theme';
import { color as palette } from '@theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useBank, useImportedAccounts } from '@/hooks/settings/bankDetail';
import { useBankActions } from '@/hooks/useBankConnect';
import { useReconnect } from '@/hooks/useReconnect';
import { log } from '@/lib/log';
import { t } from '@/i18n';
import { disconnectBank, accountLine, signInAt } from '@/i18n/compose';

// The `.switch` knob alone (Screen/SettingsBank's rows put it beside a bare "Meetellen" label inline
// in the row, prototype/parts/4-insights-settings.html:164-165) — unlike Switch.tsx, which always
// renders its own full-width label+sub row (Notifications/Telegram's `.toggle`, a different prototype
// arrangement). Same knob geometry/colour as Switch.tsx, kept local rather than reworking that shared
// component's shape for one row that doesn't use its label.
function BareSwitch({ value, onChange, label }: { value: boolean; onChange: () => void; label: string }) {
  const { color } = useTheme();
  const knob = palette.light['on-brand'];
  return (
    <Press onPress={onChange} accessibilityRole="switch" accessibilityState={{ checked: value }} accessibilityLabel={label} style={{ width: 44, height: 26, borderRadius: 13, backgroundColor: value ? color.brand : color.rule }}>
      <View style={{ position: 'absolute', top: 3, start: value ? 21 : 3, width: 20, height: 20, borderRadius: 10, backgroundColor: knob }} />
    </Press>
  );
}

function AccountRow({ name, kindLabel, line, checked, onToggle }: { name: string; kindLabel?: string; line: string; checked: boolean; onToggle: () => void }) {
  const { color, size } = useTheme();
  const lang = useSession((s) => s.lang);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt weight="500" numberOfLines={1} textStyle={{ flexShrink: 1 }}>{name}</Txt>
          {kindLabel && <Chip sm label={kindLabel} />}
        </View>
        {/* prototype/parts/1-head.html:222 `.row .main .l2{flex-wrap:wrap}` — l2 wraps, it doesn't
            ellipsize (only l1's `.name` does, line 221); the current account's own l2 needs it
            (design/reference/en/settings-bank.png wraps "€ 1.812,40" onto a second line). */}
        <LtrText style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>
          {line}
        </LtrText>
      </View>
      <Txt style="meta" color={color['ink-2']}>{t('count', lang)}</Txt>
      <BareSwitch value={checked} onChange={onToggle} label={t('count', lang)} />
    </View>
  );
}

/** One bank connection, or (`imported`) the accounts without one. */
export function Bank({ id }: { id: string }) {
  return id === 'imported' ? <Imported /> : <Connection id={id} />;
}

/** Switches an account in or out of the budget; says so when that could not be saved. */
function useSetInBudget() {
  const lang = useSession((s) => s.lang);
  const showToast = useOverlay((s) => s.showToast);
  const { setInBudget } = useBankActions();
  return (id: number, inBudget: boolean) => { setInBudget(id, inBudget).catch((e: unknown) => { log.error('bank action failed', String(e)); showToast(t('couldn-t-save-try-again', lang)); }); };
}

// Screen/SettingsBankImported (C7 C-25): nothing to renew or to disconnect.
function Imported() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const accounts = useImportedAccounts();
  const setInBudget = useSetInBudget();
  const [flipped, setFlipped] = useState(false); // the demo's one switch, which stores nothing
  if (!accounts) return null;
  return (
    <View testID="screen-settings-bank-imported" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('banks', lang), onPress: () => goBack(router, '/settings/sources/banks') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('imported-statements', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('these-accounts-have-no-bank-connection-a-new-sta', lang)}</Txt>
        <SectionHeader title={t('accounts', lang)} />
        <List card>
          {accounts.map(({ id, inBudget, ...a }) => (
            <AccountRow key={id} {...a} checked={demo ? inBudget !== flipped : inBudget} onToggle={() => (demo ? setFlipped((v) => !v) : setInBudget(id, !inBudget))} />
          ))}
        </List>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('switch-count-off-for-money-that-is-not-for-daily', lang)}</Txt>
      </ScrollView>
    </View>
  );
}

// prototype/parts/4-insights-settings.html:154-172, Screen/SettingsBank.
function Connection({ id }: { id: string }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const openDialog = useOverlay((s) => s.openDialog);
  const closeDialog = useOverlay((s) => s.closeDialog);
  const showToast = useOverlay((s) => s.showToast);
  const bank = useBank(id);
  // Phase 5: a stored connection (numeric id outside demo) acts for real; the demo's two banks stay local.
  const demo = useSession((s) => s.demo);
  const actions = useBankActions();
  const setInBudget = useSetInBudget();
  const reconnect = useReconnect();
  const real = !demo && bank?.connectionId != null;
  const fail = (e: unknown) => { log.error('bank action failed', String(e)); showToast(t('couldn-t-save-try-again', lang)); };

  // Demo-only local toggle (task-4-brief.md: "in the demo toggling only flips local state") — reset
  // when navigating to a different bank id.
  const [checked, setChecked] = useState<boolean[]>(() => (bank?.accounts ?? []).map((a) => a.inBudget));
  useEffect(() => { setChecked((bank?.accounts ?? []).map((a) => a.inBudget)); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const leaving = useRef(false); // disconnected here: the page is gone before the list is there
  if (bank === undefined || (bank === null && leaving.current)) return null;
  if (bank === null) {
    return <NotFound testID="screen-settings-bank-notfound" back={{ label: t('banks', lang), onPress: () => goBack(router, '/settings/sources/banks') }} icon="bank" text={t('this-bank-was-not-found', lang)} action={{ label: t('to-banks', lang), onPress: () => router.replace('/settings/sources/banks') }} />;
  }

  return (
    <View testID="screen-settings-bank" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('banks', lang), onPress: () => goBack(router, '/settings/sources/banks') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{bank.name}</Txt>

        <StatusCard
          style={{ marginTop: 16 }}
          title={bank.name}
          chip={bank.status ? { label: bank.status.label, status: bank.status.tone } : { label: t('connected', lang), status: 'fine' }}
          meta={bank.validUntil}
        />

        <SectionHeader title={t('accounts', lang)} />
        <List card>
          {bank.accounts.map((account, i) => (
            <AccountRow
              key={i}
              name={account.name}
              kindLabel={account.kindLabel}
              line={accountLine(account.ibanMasked, account.updated, account.balanceCents, account.goal, lang)}
              checked={real ? account.inBudget : checked[i] ?? account.inBudget}
              onToggle={real ? () => setInBudget(account.id!, !account.inBudget) : () => setChecked((c) => c.map((v, j) => (j === i ? !v : v)))}
            />
          ))}
        </List>

        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 16 }}>{bank.requestsToday}</Txt>

        <Button
          label={t('renew-consent', lang)}
          variant="secondary"
          style={{ marginTop: 24 }}
          onPress={() => {
            if (!real) return showToast(t('opens-abn-amro-in-the-browser', lang));
            reconnect({ connectionId: bank.connectionId!, ...bank.aspsp! });
          }}
        />
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>
          {signInAt(bank.name, bank.consentDays, lang)}
        </Txt>

        <Button
          label={t('disconnect', lang)}
          variant="text"
          color={color.over}
          padding={0}
          style={{ marginTop: 24, alignSelf: 'flex-start' }}
          onPress={() => openDialog('disconnect', {
            title: disconnectBank(bank.name, lang),
            body: t('new-transactions-will-no-longer-arrive-your-exis', lang),
            actions: [
              { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
              {
                label: t('disconnect-3', lang),
                variant: 'danger',
                onPress: async () => {
                  closeDialog();
                  if (real) {
                    try {
                      leaving.current = true;
                      await actions.disconnect(bank.connectionId!);
                      router.replace('/settings/sources/banks'); // a replace: the bank is gone, back must not return to its page
                    } catch (e) {
                      leaving.current = false;
                      return fail(e);
                    }
                  }
                  showToast(t('disconnected', lang));
                },
              },
            ],
          })}
        />
      </ScrollView>
    </View>
  );
}
