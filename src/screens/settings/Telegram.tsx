import { useState } from 'react';
import { NotFound } from '@/components/NotFound';
import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { StatusCard } from '@/components/StatusCard';
import { Field } from '@/components/Field';
import { List } from '@/components/List';
import { Switch } from '@/components/Switch';
import { Button } from '@/components/Button';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t, tr } from '@/i18n';

// prototype/parts/4c-extra-screens.html:185-199, Screen/SettingsTelegram. Demo-only content: no
// SettingsDemo view model (a real bot token/chat-id has no fixture to derive from), so the copy is
// ported verbatim from the prototype, same as the hub's own 'ai'/'telegram' literals (tr() passthrough
// — 'telegram' has no dictionary id, see useSettingsDemo.ts's HUB_DEFS comment).
// The phone build has no Kompas server or Telegram bot (server variant only; the hub lists these rows in
// demo only). Reached outside demo, the screen says it is not available rather than showing demo values.
export function Telegram() {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const router = useRouter();
  if (!demo) {
    return (
      <NotFound
        testID="screen-settings-telegram-unavailable"
        back={{ label: t('instellingen', lang), onPress: () => router.back() }}
        icon="send"
        text={t('nog-niet-beschikbaar', lang)}
        action={{ label: t('instellingen', lang), onPress: () => router.push('/settings') }}
      />
    );
  }
  return <TelegramScreen />;
}

function TelegramScreen() {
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

        {/* "@kompas_mo_bot" and "/check, /wish, /cash, /review" both start with a leading neutral
            character (@, /) — Arabic's UBA moves it to the far end of the run otherwise (confirmed a
            prototype defect in design/reference/ar/settings-telegram.png; fixed at the source first,
            prototype/parts/1-head.html's [dir="rtl"] LTR-isolate list, `#s-settings-telegram .kv .k` /
            `.toggle .t-meta`). Mirrored here with LtrText, now that StatusCard's `title` and Switch's
            `sub` accept a ReactNode. */}
        <StatusCard
          style={{ marginTop: 16 }}
          variant="card"
          title={<LtrText weight="400" textStyle={{ fontSize: 16, lineHeight: 20 }}>@kompas_mo_bot</LtrText>}
          chip={{ label: t('verbonden', lang), status: 'fine' }}
          meta={t('chat-id-4812-laatste-bericht-vandaag-08-00', lang)}
        />

        <Field label={t('bot-token', lang)} value="7301••••••••••••:AAH••••••••••" readOnly ltr />

        <View style={{ marginTop: 16 }}>
          <List card>
            <Switch label={t('meldingen-via-telegram', lang)} value={notifyOn} onChange={setNotifyOn} />
            <Switch
              label={t('opdrachten-toestaan', lang)}
              sub={<LtrText style="meta" color={color['ink-2']}>/check, /wish, /cash, /review</LtrText>}
              value={commandsOn}
              onChange={setCommandsOn}
            />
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
