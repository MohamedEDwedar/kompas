import { useState } from 'react';
import { useRouter } from 'expo-router';
import { KeyboardAvoidingView, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenHeader } from '@/components/ScreenHeader';
import { ChatBubble } from '@/components/ChatBubble';
import { SuggestList } from '@/components/SuggestList';
import { Icon } from '@/components/Icon';
import { useFocusRing } from '@/components/primitives/focusRing';
import { Txt } from '@/components/primitives/Txt';
import { useTheme, fontFamily } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useChat } from '@/hooks/useChat';
import { t } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';

// prototype/parts/4-insights-settings.html Screen/Chat + 4c-extra-screens.html Screen/Chat-Empty. Both
// states keep the same composer bar at the bottom (fixed, outside the scroll) — only the thread/intro
// and the suggestion set above it differ (useChat.ts).
export function Chat() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const setSession = useSession((s) => s.set);
  const { color, space, radius } = useTheme();
  const insets = useSafeAreaInsets();
  const { ring, inputStyle, focusProps } = useFocusRing();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const { thread, suggestions } = useChat();
  const [value, setValue] = useState('');

  const isEmpty = thread === null;

  function pressSuggestion() {
    // Chat-Empty's suggestions just open the (non-empty) thread (`onclick="go('chat')"`); Chat's own
    // suggestions toast, same as SuggestList everywhere else (task-11-brief.md Step 2).
    // session.state only changes when the URL carries ?state=, so clear it before the push or the
    // screen stays empty (final review #2).
    // Outside demo (empty without ?state=empty) there is no thread to open, so it toasts like Chat does.
    if (state === 'empty') { setSession({ state: null }); router.push('/chat'); }
    else showToast(t('vraag-verstuurd', lang));
  }

  return (
    <KeyboardAvoidingView
      testID={state ? `screen-chat-${state}` : 'screen-chat'}
      style={{ flex: 1, backgroundColor: color.paper }}
      // 'padding' on both platforms. Expo's guide leaves Android at `undefined` because adjustResize used
      // to shrink the window, but this app runs edge-to-edge (android/gradle.properties
      // edgeToEdgeEnabled, RN's enableEdgeToEdge -> setDecorFitsSystemWindows(false)), where Android no
      // longer resizes the window for the keyboard, so nothing would move the composer. 'padding' pads by
      // the real overlap: 0 if a window does resize, so it can't double up. KAV measures its frame
      // relative to its parent, which starts below Shell's top inset — keyboardVerticalOffset adds that
      // back so the overlap is computed in window coordinates (iOS was short by the same inset).
      behavior="padding"
      keyboardVerticalOffset={insets.top}
    >
      <ScreenHeader back={{ label: t('vandaag', lang), onPress: () => router.push('/') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24, flexGrow: 1 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('chat', lang)}</Txt>
        {isEmpty ? (
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>
            {t('vragen-over-je-eigen-cijfers-kompas-kijkt-alleen', lang)}
          </Txt>
        ) : (
          thread && (
            <View style={{ gap: 12, paddingTop: 8 }}>
              <ChatBubble from="me" text={thread.me} />
              <ChatBubble from="ai" text={thread.aiText} chip={thread.aiChip} />
            </View>
          )
        )}
        <SuggestList items={suggestions} onPress={pressSuggestion} />
      </ScrollView>
      <View style={{ paddingTop: 8, paddingHorizontal: 20, paddingBottom: 16 }}>
        <View style={[{ height: 48, borderRadius: radius.input, backgroundColor: color.sheet, borderWidth: 1, borderColor: color.rule, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }, ring]}>
          <TextInput
            {...focusProps}
            value={value}
            onChangeText={setValue}
            placeholder={t('stel-een-vraag', lang)}
            placeholderTextColor={color['ink-3']}
            style={[inputStyle, { flex: 1, minWidth: 0, fontSize: 16, color: color.ink, fontFamily: fontFamily(lang, '400') }]}
          />
          <Icon name="send" color={color.brand} />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
