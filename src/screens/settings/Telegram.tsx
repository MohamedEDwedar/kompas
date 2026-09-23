import { useState } from 'react';
import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { StatusCard } from '@/components/StatusCard';
import { Field } from '@/components/Field';
import { List } from '@/components/List';
import { Switch } from '@/components/Switch';
import { Button } from '@/components/Button';
import { Txt } from '@/components/primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t, tr } from '@/i18n';

// prototype/parts/4c-extra-screens.html:185-199, Screen/SettingsTelegram. Demo-only content: no
// SettingsDemo view model (a real bot token/chat-id has no fixture to derive from), so the copy is
// ported verbatim from the prototype, same as the hub's own 'ai'/'telegram' literals (tr() passthrough
// — 'telegram' has no dictionary id, see useSettingsDemo.ts's HUB_DEFS comment).
export function Telegram() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { showToast } = useOverlay();
  const [notifyOn, setNotifyOn] = useState(true);
  const [commandsOn, setCommandsOn] = useState(true);

  return (
    <View testID="screen-settings-telegram" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('instellingen', lang), onPress: () => router.push('/settings') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{tr('Telegram', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('meldingen-en-snelle-opdrachten-via-je-eigen-bot-', lang)}</Txt>

        {/* StatusCard's `title` is plain text (KvRow's `bold` prop, string-only — ruling: reuse D2's
            KvRow exactly as specced, no ReactNode). "@kompas_mo_bot" is all-Latin/digits, so Unicode's
            bidi algorithm already keeps it LTR inside Arabic without an explicit LtrText wrapper. */}
        <StatusCard
          style={{ marginTop: 16 }}
          variant="card"
          title="@kompas_mo_bot"
          chip={{ label: t('verbonden', lang), status: 'fine' }}
          meta={t('chat-id-4812-laatste-bericht-vandaag-08-00', lang)}
        />

        <Field label={t('bot-token', lang)} value="7301••••••••••••:AAH••••••••••" readOnly ltr />

        <View style={{ marginTop: 16 }}>
          <List card>
            <Switch label={t('meldingen-via-telegram', lang)} value={notifyOn} onChange={setNotifyOn} />
            <Switch label={t('opdrachten-toestaan', lang)} sub="/check, /wish, /cash, /review" value={commandsOn} onChange={setCommandsOn} />
          </List>
        </View>

        <Button
          label={t('stuur-testbericht', lang)}
          variant="secondary"
          style={{ marginTop: 20 }}
          onPress={() => showToast(t('testbericht-verstuurd', lang))}
        />
      </ScrollView>
    </View>
  );
}
