import { useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { ScrollView, TextInput, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { ReviewSection } from '@/components/ReviewSection';
import { Button } from '@/components/Button';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { Press } from '@/components/primitives/Pressable';
import { useTheme, fontFamily } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useReview } from '@/hooks/useReview';
import { useNarration } from '@/hooks/useNarration';
import { NotFound } from '@/components/NotFound';
import { t } from '@/i18n';
import { formatCents } from '@/lib/money';
import { useFocusRing } from '@/components/primitives/focusRing';
import { useCompleteReview } from '@/hooks/usePlanWrites';
import { log } from '@/lib/log';

// prototype/parts/1-head.html:179-181 `.kv`. Inlined here (not a shared component) the same way
// ReceiptDetail inlines its own single kv row — Weekly review is the only screen with more than one,
// and its three rows show two different kinds of value (a plain amount, and the "spent of limit"
// composed sentence), so this takes an already-formatted `value` string rather than raw cents.
function Kv({ label, value }: { label: string; value: string }) {
  const { color } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
      <Txt style="meta" color={color['ink-2']}>{label}</Txt>
      <LtrText style="amount" weight="500">{value}</LtrText>
    </View>
  );
}

// prototype/parts/1-head.html:410 `.cleanup a`. Controller ruling 2: not `Button variant="text"` (fixed
// 48px box) — a plain Press + Txt matches the prototype's auto-height link exactly, same fix as Chat's
// SuggestList.
function CleanupLink({ label, onPress }: { label: string; onPress: () => void }) {
  const { color } = useTheme();
  return (
    <Press onPress={onPress} style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: color.rule }}>
      <Txt weight="500" color={color.brand}>{label}</Txt>
    </Press>
  );
}

// prototype/parts/4-insights-settings.html Screen/WeeklyReview (`no-tabs` — no bottom tab bar). Data
// from useReview() — fixture-derived in demo, Phase 6b computes the real numbers from the closed cycle.
export function WeeklyReview() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space, radius } = useTheme();
  const { ring, inputStyle, focusProps } = useFocusRing();
  const showToast = useOverlay((s) => s.showToast);
  const review = useReview();
  const { data: narration } = useNarration();
  const demo = useSession((s) => s.demo);
  const [note, setNote] = useState('');

  const complete = useCompleteReview();
  if (review === undefined) return null; // real week loading
  if (!review) {
    return <NotFound testID="screen-review-empty" back={{ label: t('today', lang), onPress: () => goBack(router, '/') }} icon="insight" text={t('nothing-yet', lang)} action={{ label: t('to-today', lang), onPress: () => router.push('/') }} />;
  }

  return (
    <View testID="screen-review" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('today', lang), onPress: () => goBack(router, '/') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('weekly-review', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{review.rangeLabel}</Txt>

        <ReviewSection title={t('this-week', lang)}>
          <Kv label={review.variable.label} value={review.variable.amountLabel} />
          {/* prototype/parts/1-head.html:409 `.review-sec p{margin:0;font-size:14px}` — no line-height
              of its own, so it inherits `.phone`'s 24px base (a length, not a scaling multiplier) rather
              than the `meta` text token's 20px, same "day-head" pitfall noted in Transactions.tsx's
              groupByDay; margin is explicitly 0, so no gap is added above it beyond the kv row's own
              min-height (task-11 fix-round-1: an invented marginTop:6 here pushed every section below it
              down by exactly that much). */}
          {!!review.top3Label && <Txt style="meta" color={color['ink-2']} textStyle={{ lineHeight: 24 }}>{review.top3Label}</Txt>}
        </ReviewSection>

        <ReviewSection title={t('next-7-days', lang)}>
          {review.upcoming.map((row) => (
            <Kv key={row.label} label={row.label} value={formatCents(row.cents, { lang })} />
          ))}
          {review.balanceAfter && <Kv label={review.balanceAfter.label} value={formatCents(review.balanceAfter.cents, { lang })} />}
        </ReviewSection>

        {/* Real weeks show the cycle's checked narration (Phase 8); without a model the section waits for one. */}
        {(review.narration ?? narration?.text) != null && (
          <ReviewSection title={t('where-did-the-money-go', lang)}>
            <Txt style="meta" color={color['ink-2']} textStyle={{ lineHeight: 24 }}>{review.narration ?? narration?.text}</Txt>
          </ReviewSection>
        )}

        <ReviewSection title={t('to-tidy-up', lang)}>
          <View>
            {review.cleanup.map((item) => (
              <CleanupLink key={item.link} label={item.label} onPress={() => router.push(item.link as Href)} />
            ))}
            {review.cleanup.length === 0 && <Txt style="meta" color={color['ink-2']} textStyle={{ lineHeight: 24 }}>{t('nothing-to-tidy-up', lang)}</Txt>}
          </View>
        </ReviewSection>

        <ReviewSection title={t('anything-special-this-week', lang)}>
          <View style={[{ height: 48, borderRadius: radius.input, backgroundColor: color.paper, borderWidth: 1, borderColor: color.rule, paddingHorizontal: 14, justifyContent: 'center' }, ring]}>
            <TextInput
              {...focusProps}
              value={note}
              onChangeText={setNote}
              placeholder={t('optional', lang)}
              placeholderTextColor={color['ink-3']}
              style={[inputStyle, { fontSize: 16, color: color.ink, fontFamily: fontFamily(lang, '400') }]}
            />
          </View>
        </ReviewSection>

        <Button
          label={t('done', lang)}
          style={{ marginTop: 32 }}
          onPress={() => {
            // Outside demo "Klaar" marks this week done (Today's card and the reminder stop) and keeps the note.
            if (!demo) void complete.mutateAsync(note.trim() || null).catch((e) => log.error('review.complete failed', String(e)));
            router.push('/');
            showToast(t('weekly-review-done', lang));
          }}
        />
      </ScrollView>
    </View>
  );
}
