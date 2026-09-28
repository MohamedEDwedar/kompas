import { useEffect, useRef } from 'react';
import { Animated, View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Avatar } from './Avatar';
import { Chip } from './Chip';
import { Button } from './Button';
import { MoneyText } from './MoneyText';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { useDur } from '@/lib/motion';
import { useSession } from '@/state/session';
import { t, trStored } from '@/i18n';

export interface CandidateModel {
  id: number;
  name: string;
  initials: string;
  categoryKey: string;
  categoryLabel: string;
  amountCents: number;
  cadence: 'monthly' | 'quarterly' | 'yearly';
  cadenceLabel: string;
  seenLabel: string;
  sure: boolean;
  day: number;
  seen: { date: string; cents: number }[];
  // Phase 2: the table the row lives in, and a key unique across both tables; absent means a fixed cost.
  kind?: 'commitment' | 'income';
  key?: string;
}

// prototype/parts/1-head.html:253 `.confirm{...max-height:260px}` — the resting state's own cap (not a
// measured "natural" height: real content never gets near it), so `gone` animates this fixed number down
// to 0 rather than measuring layout on every render.
const REST_MAX_HEIGHT = 260;

// prototype/parts/1-head.html:252-260 `.confirm` + `.confirm .head/.meta/.actions`; prototype/parts/
// 7-js.html:129 candCard() (the ".chips"/"hoge zekerheid" row). `gone` is the dismiss transition:
// `.confirm{transition:opacity var(--dur-row),max-height var(--dur-row)}` +
// `.confirm.gone{opacity:0;max-height:0;padding-top:0;padding-bottom:0;margin-top:0}` — only opacity and
// max-height are in the CSS `transition` list, so padding-top/padding-bottom/margin-top snap instantly
// (not animated) while opacity/max-height ease over 180ms; ported the same way below (Animated on
// opacity+maxHeight only, gone ? 0 : constant directly on the padding/margin). A later task wires the
// actual list removal after the animation completes — this component only renders the transition itself.
export function ConfirmCard({ c, onConfirm, onDismiss, onEdit, gone }: {
  c: CandidateModel;
  onConfirm: () => void;
  onDismiss: () => void;
  onEdit: () => void;
  gone?: boolean;
}) {
  const lang = useSession((s) => s.lang);
  const { color, radius, shadow } = useTheme();
  const durRow = useDur('row'); // prototype/parts/1-head.html:44 `--dur-row:180ms`
  const target = gone ? 1 : 0;
  const progress = useRef(new Animated.Value(target)).current;
  const shown = useRef(target); // animate a real change only, never a no-op run on mount (Switch.tsx)
  useEffect(() => {
    if (shown.current === target) return;
    shown.current = target;
    const anim = Animated.timing(progress, { toValue: target, duration: durRow, useNativeDriver: false });
    anim.start();
    return () => anim.stop();
  }, [target, progress, durRow]);
  const opacity = progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const maxHeight = progress.interpolate({ inputRange: [0, 1], outputRange: [REST_MAX_HEIGHT, 0] });
  return (
    <Animated.View
      testID="confirm-card"
      style={[
        { backgroundColor: color.sheet, borderRadius: radius.card, paddingTop: gone ? 0 : 14, paddingBottom: gone ? 0 : 14, paddingHorizontal: 16, marginTop: gone ? 0 : 12, overflow: 'hidden' },
        boxShadow(shadow.card),
        { opacity, maxHeight },
      ]}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
        <Press onPress={onEdit} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 }}>
          <Avatar initials={c.initials} categoryKey={c.categoryKey} />
          <Txt weight="500" numberOfLines={1} textStyle={{ flexShrink: 1 }}>{trStored(c.name, lang)}</Txt>
        </Press>
        <MoneyText cents={c.amountCents} size="m" />
      </View>
      {/* prototype/parts/7-js.html candidateCard(): `${c.c} · ${c.seen}` — c.c is the CADENCE
          ("maandelijks"), not the category (that's the chip below, c.cat) — task-6 fix: this line was
          rendering categoryLabel twice (here and in the chip) and never showing the cadence at all. */}
      {/* prototype/parts/1-head.html:257 `.confirm .meta{font-size:14px;margin-top:2px}` sets no
          line-height of its own, so — unlike the `.t-meta` class's own explicit 14px/20px — this div
          inherits `.phone`'s 16px/24px line-height (task-6 fix: the "meta" Txt preset's 20px made a
          2-line wrap 8px short, only visible once real content wraps — Dutch's own longer sender meta
          line here, not English/Arabic's shorter translation). */}
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2, paddingInlineStart: 52, lineHeight: 24 }}>
        {`${c.cadenceLabel} · ${c.seenLabel}`}
      </Txt>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, paddingInlineStart: 52, flexWrap: 'wrap' }}>
        <Chip label={c.categoryLabel} variant="category" categoryKey={c.categoryKey} sm />
        {c.sure && <Chip label={t('high-confidence', lang)} variant="status" status="fine" sm />}
      </View>
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 12, alignItems: 'center' }}>
        <Button label={t('confirm', lang)} variant="primary" small onPress={onConfirm} />
        <Button label={t('dismiss', lang)} variant="text" small onPress={onDismiss} />
      </View>
    </Animated.View>
  );
}
