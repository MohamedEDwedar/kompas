import { useState } from 'react';
import { useRouter } from 'expo-router';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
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

// prototype/parts/4-insights-settings.html Screen/Chat + 4c-extra-screens.html Screen/Chat-Empty. Both
// states keep the same composer bar at the bottom (fixed, outside the scroll) — only the thread/intro
// and the suggestion set above it differ (useChat.ts).
export function Chat() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const setSession = useSession((s) => s.set);
  const { color, space, radius } = useTheme();
  const { ring, focusProps } = useFocusRing();
  const { showToast } = useOverlay();
  const { thread, suggestions } = useChat();
  const [value, setValue] = useState('');

  const isEmpty = state === 'empty';

  function pressSuggestion() {
    // Chat-Empty's suggestions just open the (non-empty) thread (`onclick="go('chat')"`); Chat's own
    // suggestions toast, same as SuggestList everywhere else (task-11-brief.md Step 2).
    // session.state only changes when the URL carries ?state=, so clear it before the push or the
    // screen stays empty (final review #2).
    if (isEmpty) { setSession({ state: null }); router.push('/chat'); }
    else showToast(t('vraag-verstuurd', lang));
  }

  return (
    <KeyboardAvoidingView
      testID={state ? `screen-chat-${state}` : 'screen-chat'}
      style={{ flex: 1, backgroundColor: color.paper }}
      // Expo's keyboard guide: 'padding' on iOS, none on Android, whose default softwareKeyboardLayoutMode
      // 'resize' (adjustResize, @expo/config-plugins WindowSoftInputMode.js) already shrinks the window.
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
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
            style={{ outlineStyle: 'solid', outlineWidth: 0, flex: 1, minWidth: 0, fontSize: 16, color: color.ink, fontFamily: fontFamily(lang, '400') }}
          />
          <Icon name="send" color={color.brand} />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
