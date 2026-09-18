import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, RadialGradient, Stop, Circle } from 'react-native-svg';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Press } from './primitives/Pressable';
import { MoneyText } from './MoneyText';
import { useTheme, tint } from '@/lib/theme';
import { color as palette } from '@theme';
import { t } from '@/i18n';

export function HeroNumber({ safeCents, meta, metaLink, progress, negative, onPress }: {
  safeCents: number | null;
  meta?: string;
  metaLink?: { label: string; onPress: () => void };
  progress?: { fraction: number; tick: number; start: string; middle: string; end: string };
  negative?: boolean;
  onPress?: () => void;
}) {
  const { color, radius, shadow } = useTheme();
  const [s1] = shadow.hero;
  const white = palette.light['on-brand']; // prototype .hero text is literally white in both themes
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
        shadowColor: s1.color,
        shadowOffset: { width: s1.x, height: s1.y },
        shadowOpacity: 1,
        shadowRadius: s1.blur,
        elevation: 6,
      }}
    >
      <Svg width={220} height={220} style={{ position: 'absolute', top: -70, end: -60 }} pointerEvents="none">
        <Defs>
          <RadialGradient id="hero-glow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={color['hero-glow']} stopOpacity={0.45} />
            <Stop offset="0.72" stopColor={color['hero-glow']} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={110} cy={110} r={110} fill="url(#hero-glow)" />
      </Svg>
      {/* prototype/parts/1-head.html's .hero .label/.meta/.hero-foot only override font-size; line-height
          is inherited from .phone's 16px/24px body font, not the shorter meta/small token pairing. */}
      <Txt style="meta" color={tint(white, 0.78)} textStyle={{ fontSize: 14, lineHeight: 24 }}>{t('vrij-te-besteden')}</Txt>
      <View style={{ marginTop: 2 }}>
        {safeCents === null
          ? <LtrText style="hero" color={tint(white, 0.5)}>{'—'}</LtrText>
          : <MoneyText cents={safeCents} size="hero" color={white} />}
      </View>
      {meta && <Txt style="meta" color={tint(white, 0.85)} textStyle={{ fontSize: 14, lineHeight: 24, marginTop: 4 }}>{meta}</Txt>}
      {metaLink && (
        <Press onPress={metaLink.onPress}>
          <Txt style="body" color={white} textStyle={{ marginTop: 4, textDecorationLine: 'underline' }}>{metaLink.label}</Txt>
        </Press>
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
    </LinearGradient>
  );
  return onPress ? <Press onPress={onPress}>{body}</Press> : body;
}
