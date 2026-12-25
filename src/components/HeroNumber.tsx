import { View, type LayoutChangeEvent } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, RadialGradient, Stop, Circle } from 'react-native-svg';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Press } from './primitives/Pressable';
import { MoneyText } from './MoneyText';
import { CompassRing } from './CompassRing';
import { useTheme, tint } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { color as palette } from '@theme';
import { t, dirOf } from '@/i18n';
import { useSession } from '@/state/session';
import { formatCount } from '@/lib/money';

export function HeroNumber({ safeCents, meta, metaLink, progress, negative, onPress, flat, ring, onLayout }: {
  safeCents: number | null;
  meta?: string;
  metaLink?: { label: string; onPress: () => void };
  progress?: { fraction: number; tick: number; start: string; middle: string; end: string };
  negative?: boolean;
  onPress?: () => void;
  // kompas-ui-spec.md §4 HeroNumber flat (24 Sep 2026): set on the Today sky, no card; `ring` is the cycle
  // dial beside it (fraction elapsed, days left in the centre, "dag 21 van 31" under it).
  flat?: boolean;
  ring?: { fraction: number; days: number; daysLabel: string; caption: string };
  onLayout?: (e: LayoutChangeEvent) => void;
}) {
  if (flat) return <FlatHero {...{ safeCents, meta, metaLink, negative, onPress, ring, onLayout }} />;
  const { color, radius, shadow } = useTheme();
  const rtl = dirOf(useSession((s) => s.lang)) === 'rtl';
  const white = palette.light['on-brand']; // prototype .hero text is literally white in both themes
  const numBox = safeCents === null
    ? <LtrText style="hero" color={tint(white, 0.5)}>{'—'}</LtrText>
    : <MoneyText cents={safeCents} size="hero" color={white} />;
  const linkTxt = metaLink && (
    <Press onPress={metaLink.onPress}>
      <Txt style="body" weight="500" color={white} textStyle={{ fontSize: 16, textDecorationLine: 'underline' }}>{metaLink.label}</Txt>
    </Press>
  );
  // prototype/parts/1-head.html:126 `.phone[dir="rtl"] .t-hero{display:inline-block}` — only in RTL,
  // the dash/amount box becomes inline-block, so its next sibling (the link button, itself an
  // inline-level <button>) flows onto the SAME line instead of starting a new block row below it
  // (verified against the prototype's own rendering: Screen/Today-NoPayday's hero is 112px tall in
  // ar, not 136 — the em-dash and "Stel je salarisdag in" share one line). LTR has no such rule, so
  // the link stays on its own line there, same as `meta`'s.
  const inlineLink = rtl && safeCents === null && metaLink;
  const gradient: [string, string] = negative ? [color['hero-negative-1'], color.over] : [color['hero-1'], color['hero-2']];
  const body = (
    <LinearGradient
      colors={gradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{
        marginTop: 12,
        paddingTop: 20,
        paddingHorizontal: 20,
        paddingBottom: 18,
        borderRadius: radius.hero,
        overflow: 'hidden',
        ...boxShadow(shadow.hero),
      }}
    >
      {/* prototype/parts/1-head.html's .hero .label/.meta/.hero-foot only override font-size; line-height
          is inherited from .phone's 16px/24px body font, not the shorter meta/small token pairing. */}
      <Txt style="meta" color={tint(white, 0.78)} textStyle={{ fontSize: 14, lineHeight: 24 }}>{t('left-to-spend')}</Txt>
      {/* prototype/parts/1-head.html:125 `.hero .num{text-align:start}` (the rtl rule only restates
          the same default) — the amount's own digits stay LTR-isolated (MoneyText/LtrText), but the
          box that holds them must still align to the logical "start" (flex-start honours the ambient
          direction: right in RTL, left in LTR) rather than default-stretch-and-pack-physical-left. */}
      {inlineLink ? (
        <View style={{ marginTop: 2, flexDirection: 'row', alignItems: 'baseline', alignSelf: 'flex-start', gap: 6 }}>
          {numBox}
          {linkTxt}
        </View>
      ) : (
        <>
          <View style={{ marginTop: 2, alignItems: 'flex-start' }}>{numBox}</View>
          {meta && <Txt style="meta" color={tint(white, 0.85)} textStyle={{ fontSize: 14, lineHeight: 24, marginTop: 4 }}>{meta}</Txt>}
          {/* prototype/parts/1-head.html:170 `.hero .link` is white and underlined, with no
              margin-top of its own (unlike `.meta`'s 4px); its weight comes from the generic
              `.link{font:500 14px/20px}` rule (line149), with `.link.body{font-size:16px;line-height:24px}`
              (line150) only overriding the size/line-height back to the body scale, not the weight.
              `.body` here is a distinct prototype class from `.t-body` (the ordinary body-text style,
              which the RTL rule at line122 bumps to 17px in Arabic) — `.link.body` is never in that
              selector list, so its 16px stays 16px in every language; the shared "body" Txt preset
              must not auto-bump it. */}
          {linkTxt}
        </>
      )}
      {progress && (
        <>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: tint(white, 0.22), marginTop: 16 }}>
            <View style={{ position: 'absolute', start: 0, top: 0, bottom: 0, width: `${progress.fraction * 100}%`, borderRadius: 3, backgroundColor: white }} />
            <View style={{ position: 'absolute', top: -4, width: 14, height: 14, borderRadius: 7, backgroundColor: white, start: `${progress.tick * 100}%`, marginStart: -7, borderWidth: 3, borderColor: tint(white, 0.3) }} />
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }}>
            <Txt style="small" color={tint(white, 0.75)} textStyle={{ lineHeight: 24 }}>{progress.start}</Txt>
            <Txt style="small" color={tint(white, 0.75)} textStyle={{ lineHeight: 24 }}>{progress.middle}</Txt>
            <Txt style="small" color={tint(white, 0.75)} textStyle={{ lineHeight: 24 }}>{progress.end}</Txt>
          </View>
        </>
      )}
      {/* 1-head.html:162 `.hero::after{inset-inline-end:-60px;top:-70px;width:220px;height:220px;
          background:radial-gradient(closest-side,var(--color-hero-glow),transparent 72%);opacity:.45}`,
          encoded stop for stop: closest-side on a 220px circle is r=50%, the glow runs from full
          hero-glow at 0 to transparent at 72%, and the whole layer is .45 opaque. `::after` is the
          hero's last, absolutely positioned box, so it paints over the label, amount and bar — hence
          the last child here, not the first. */}
      {/* The logical `end` offset sits on a View: react-native-svg's web <svg> resolved `end` to the
          physical right in Arabic too, putting the glow on the wrong side of ar/today*.png. */}
      <View testID="hero-glow" pointerEvents="none" style={{ position: 'absolute', top: -70, end: -60, width: 220, height: 220, opacity: 0.45 }}>
        <Svg width={220} height={220}>
          <Defs>
            <RadialGradient id="hero-glow" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={color['hero-glow']} stopOpacity={1} />
              <Stop offset="0.72" stopColor={color['hero-glow']} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={110} cy={110} r={110} fill="url(#hero-glow)" />
        </Svg>
      </View>
    </LinearGradient>
  );
  return onPress ? <Press onPress={onPress}>{body}</Press> : body;
}

// The flat hero on the sky (prototype `.hero.flat`): label + "Hoe is dit berekend?" pill, the 52 px figure
// (46 when negative, cents 30), the meta line, and the CompassRing dial (104 px, bezel, north tick, needle)
// with its caption. Without a ring (first run, no payday) it is label, dash and the meta line or link.
function FlatHero({ safeCents, meta, metaLink, negative, onPress, ring, onLayout }: { safeCents: number | null; meta?: string; metaLink?: { label: string; onPress: () => void }; negative?: boolean; onPress?: () => void; ring?: { fraction: number; days: number; daysLabel: string; caption: string }; onLayout?: (e: LayoutChangeEvent) => void }) {
  const white = palette.light['on-brand'];
  const lang = useSession((st) => st.lang);
  const label = <Txt weight="500" color={tint(white, 0.84)} textStyle={{ fontSize: 14, lineHeight: 20 }}>{t('left-to-spend')}</Txt>;
  const num = safeCents === null
    ? <LtrText style="hero" color={tint(white, 0.5)}>{'—'}</LtrText>
    : <MoneyText cents={safeCents} size="hero" color={white} heroSize={negative ? 46 : 52} centsSize={30} />;
  // Same RTL rule as the card hero above: in Arabic the dash box is inline, so the link follows on its line.
  const inlineLink = dirOf(lang) === 'rtl' && safeCents === null && !!metaLink;
  const link = metaLink && (
    <Press onPress={metaLink.onPress}>
      <Txt weight="500" color={white} textStyle={{ fontSize: 16, lineHeight: 24, textDecorationLine: 'underline' }}>{metaLink.label}</Txt>
    </Press>
  );
  const body = (
    <View testID="hero" onLayout={onLayout} style={{ paddingTop: 2 }}>
      {ring ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ minWidth: 0, flexShrink: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              {label}
              <View testID="hero-pill" style={{ minHeight: 24, paddingVertical: 4, flexShrink: 1, paddingHorizontal: 9, borderRadius: 13, backgroundColor: tint(white, 0.16), justifyContent: 'center' }}>
                <Txt weight="500" color={white} textStyle={{ fontSize: 11, lineHeight: 16 }}>{t('how-is-this-calculated')}</Txt>
              </View>
            </View>
            <View style={{ marginTop: 4, alignItems: 'flex-start' }}>{num}</View>
            {meta && <Txt color={tint(white, 0.9)} textStyle={{ fontSize: 14, lineHeight: 20, marginTop: 2 }}>{meta}</Txt>}
          </View>
          <View style={{ alignItems: 'center', gap: 6 }}>
            <CompassRing testID="hero-ring" fraction={ring.fraction} color={white} size={104} stroke={8} light bezel north needle>
              {/* The dial has one size, so what is in it grows only a little with the text size. */}
              <LtrText maxFontSizeMultiplier={1.2} style="figure" color={white} textStyle={{ fontSize: 28, lineHeight: 30 }}>{formatCount(ring.days, { lang })}</LtrText>
              <Txt maxFontSizeMultiplier={1.2} weight="500" color={tint(white, 0.85)} textStyle={{ fontSize: 11, lineHeight: 14 }}>{ring.daysLabel}</Txt>
            </CompassRing>
            <Txt weight="500" color={tint(white, 0.82)} textStyle={{ fontSize: 11, lineHeight: 14 }}>{ring.caption}</Txt>
          </View>
        </View>
      ) : (
        <>
          {label}
          {inlineLink ? (
            <View testID="hero-inline-link" style={{ marginTop: 4, flexDirection: 'row', alignItems: 'baseline', alignSelf: 'flex-start', gap: 6 }}>
              {num}
              {link}
            </View>
          ) : (
            <>
              <View style={{ marginTop: 4, alignItems: 'flex-start' }}>{num}</View>
              {meta && <Txt color={tint(white, 0.9)} textStyle={{ fontSize: 14, lineHeight: 20, marginTop: 2 }}>{meta}</Txt>}
              {link}
            </>
          )}
        </>
      )}
    </View>
  );
  return onPress ? <Press onPress={onPress}>{body}</Press> : body;
}
