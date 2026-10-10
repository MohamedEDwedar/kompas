import { useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { resolveLegacy } from '@/navigation/legacyRoutes';
import { goBack } from '@/navigation/goBack';
import { LinearGradient } from 'expo-linear-gradient';
import { KeyboardAvoidingView, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenHeader } from '@/components/ScreenHeader';
import { ChatBubble } from '@/components/ChatBubble';
import { SuggestList } from '@/components/SuggestList';
import { Icon } from '@/components/Icon';
import { useFocusRing } from '@/components/primitives/focusRing';
import { Txt } from '@/components/primitives/Txt';
import { Brand } from '@/components/Brand';
import { Press } from '@/components/primitives/Pressable';
import { useTheme, fontFamily, categoryColor } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { color as palette } from '@theme';
import { useToday } from '@/hooks/useToday';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useChat } from '@/hooks/useChat';
import { t, trStored } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';

// prototype/parts/4-insights-settings.html Screen/Chat + 4c-extra-screens.html Screen/Chat-Empty and
// Screen/Chat-Live (`?state=live`: a model answer and a question in progress; its send opens the confirm
// dialog, useChat.ts). All states keep the same composer bar at the bottom (fixed, outside the scroll) — only the thread/intro
// and the suggestion set above it differ (useChat.ts).
export function Chat() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const setSession = useSession((s) => s.set);
  const { color, space, shadow } = useTheme();
  // The stack chart in an answer is the period's budget spend (the Today model, like PeriodBar).
  const { data: today } = useToday();
  const stackItems = (today?.categories ?? []).map((c) => ({ key: c.categoryKey, label: trStored(c.label, lang), cents: c.spentCents, color: categoryColor(c.categoryKey) }));
  const insets = useSafeAreaInsets();
  const { ring, inputStyle, focusProps } = useFocusRing();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const { thread, suggestions, send, pending } = useChat();
  const demo = useSession((s) => s.demo);
  const [value, setValue] = useState('');

  const isEmpty = thread === null;
  const sendBusy = pending && !demo; // a question is being answered: send is off

  // Phase 8 (Screen/Chat-Live): outside demo a question goes to the model; one that could not be answered
  // (no provider, provider down — the hook toasts why) comes back into the composer.
  async function ask(text: string) {
    const q = text.trim();
    if (!q) return;
    if (pending && !demo) return void useOverlay.getState().showToast(t('one-question-at-a-time', lang)); // the text stays in the box
    setValue('');
    if (!(await send(q))) setValue(q);
  }

  function pressSuggestion(text: string) {
    if (!demo && state !== 'empty') return void ask(text);
    // Chat-Empty's suggestions just open the (non-empty) thread (`onclick="go('chat')"`); Chat's own
    // suggestions toast, same as SuggestList everywhere else (task-11-brief.md Step 2).
    // session.state only changes when the URL carries ?state=, so clear it before the push or the
    // screen stays empty (final review #2).
    // Outside demo (empty without ?state=empty) there is no thread to open, so it toasts like Chat does.
    if (state === 'empty') { setSession({ state: null }); router.push('/assistant'); }
    else showToast(t('question-sent', lang));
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
      <ScreenHeader back={{ label: t('back', lang), onPress: () => goBack(router, '/') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24, flexGrow: 1 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('assistant', lang)}</Txt>
        {isEmpty ? (
          <>
            {/* `.chat-intro`: the 48 px mark over the intro line (max 32ch), then the stacked suggestions. */}
            <View style={{ alignItems: 'flex-start', gap: 12, paddingTop: 20, paddingBottom: 4 }}>
              <Brand size={48} />
              <Txt style="body" textStyle={{ maxWidth: 300 }}>{t('questions-about-your-own-numbers-kompas-changes-', lang)}</Txt>
            </View>
            <SuggestList stack items={suggestions} onPress={pressSuggestion} />
          </>
        ) : (
          thread && (
            <>
              <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{t('questions-about-your-own-numbers-kompas-changes-', lang)}</Txt>
              <View style={{ gap: 18, paddingTop: 14 }}>
                {thread.map((x, i) => (
                  <View key={i} style={{ gap: 18 }}>
                    <ChatBubble from="me" text={x.me} />
                    <ChatBubble from="ai" answer={x.ai} stackItems={stackItems} onFollowup={(f) => (f.route ? router.push(resolveLegacy(f.route) as Href) : showToast(t('question-sent', lang)))} />
                  </View>
                ))}
              </View>
            </>
          )
        )}
      </ScrollView>
      {!isEmpty && <SuggestList items={suggestions} onPress={pressSuggestion} />}
      {/* `.composer`: padding 6 20 14 — a 48 px pill input and the 44 px round gradient send button. */}
      <View style={{ paddingTop: 6, paddingHorizontal: 20, paddingBottom: 14, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={[{ flex: 1, height: 48, borderRadius: 24, backgroundColor: color.sheet, borderWidth: 1, borderColor: color.rule, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center' }, ring]}>
          <TextInput
            {...focusProps}
            value={value}
            onChangeText={setValue}
            onSubmitEditing={!demo && state !== 'empty' ? () => ask(value) : undefined}
            returnKeyType="send"
            placeholder={t('ask-a-question', lang)}
            placeholderTextColor={color['ink-3']}
            style={[inputStyle, { flex: 1, minWidth: 0, fontSize: 16, color: color.ink, fontFamily: fontFamily(lang, '400') }]}
          />
        </View>
        <Press accessibilityRole="button" accessibilityLabel={t('send', lang)} disabled={sendBusy} style={sendBusy ? { opacity: 0.5 } : undefined} onPress={!demo && state !== 'empty' ? () => ask(value) : state === 'live' ? () => void send(value) : isEmpty ? () => pressSuggestion('') : () => showToast(t('question-sent', lang))}>
          <LinearGradient colors={[color.brand, color['brand-deep']]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }, boxShadow(shadow.button)]}>
            <Icon name="send" size={20} strokeWidth={2} color={palette.light['on-brand']} />
          </LinearGradient>
        </Press>
      </View>
    </KeyboardAvoidingView>
  );
}
