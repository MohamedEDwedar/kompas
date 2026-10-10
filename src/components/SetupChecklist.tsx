import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Press } from './primitives/Pressable';
import { Card } from './Card';
import { Button } from './Button';
import { Icon, RowChevron } from './Icon';
import { CompassRing } from './CompassRing';
import { MiniTrack } from './FigureTile';
import { tint, useTheme } from '@/lib/theme';
import { color as palette } from '@theme';
import type { SetupChecklistModel, SetupStepModel } from '@/hooks/useToday';
import { t } from '@/i18n';
import { useSession } from '@/state/session';
import { formatCount } from '@/lib/money';

// kompas-ui-spec.md §5.1 (27 Sep 2026), prototype 2-shell.html #s-today-setup `.setup-hero`: the first run's
// welcome on the sky, with the CompassRing counting the setup steps done.
export function SetupHero({ model }: { model: SetupChecklistModel }) {
  const lang = useSession((s) => s.lang);
  const white = palette.light['on-brand'];
  return (
    <View testID="setup-hero" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 2 }}>
      <View style={{ minWidth: 0, flexShrink: 1 }}>
        <Txt weight="500" color={tint(white, 0.84)} textStyle={{ fontSize: 14, lineHeight: 20 }}>{t('getting-started', lang)}</Txt>
        <Txt style="title" color={white} textStyle={{ marginTop: 2 }}>{t('welcome-to-kompas', lang)}</Txt>
        <Txt color={tint(white, 0.9)} textStyle={{ fontSize: 14, lineHeight: 20, marginTop: 2 }}>{model.remaining}</Txt>
      </View>
      <CompassRing testID="setup-ring" fraction={model.done / model.total} color={white} size={104} stroke={8} light bezel north needle>
        <LtrText style="figure" color={white} textStyle={{ fontSize: 28, lineHeight: 30 }}>{formatCount(model.done, { lang })}</LtrText>
        <Txt weight="500" color={tint(white, 0.85)} textStyle={{ fontSize: 11, lineHeight: 14 }}>{t('of-3', lang)}</Txt>
      </CompassRing>
    </View>
  );
}

// `.setup.card`: the steps from empty to useful. The next step alone carries the primary button; a done step
// shows a brand tick and its value; open steps are rows with a chevron. Every row opens its screen or sheet.
export function SetupChecklist({ model, onStep }: { model: SetupChecklistModel; onStep: (s: SetupStepModel) => void }) {
  const { color } = useTheme();
  return (
    <Card testID="setup-checklist" padded={false} style={{ marginTop: 14, padding: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
        <Txt style="section">{model.title}</Txt>
        <Txt weight="500" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18 }}>{model.count}</Txt>
      </View>
      <View style={{ marginBottom: 6 }}>
        <MiniTrack color={color.brand} segments={[{ fraction: model.done / model.total }]} />
      </View>
      {model.steps.map((s, i) => <Step key={s.key} step={s} first={i === 0} onPress={() => onStep(s)} />)}
    </Card>
  );
}

function Step({ step, first, onPress }: { step: SetupStepModel; first: boolean; onPress: () => void }) {
  const { color } = useTheme();
  const done = step.state === 'done';
  const next = step.state === 'next';
  const action = next ? step.action : undefined;
  const hasButton = !!action;
  const dot = (
    <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: done || next ? color.brand : color['ink-3'], backgroundColor: done ? color.brand : 'transparent', alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>
      {done && <Icon name="check" size={14} color={color['on-brand']} strokeWidth={3} />}
      {next && <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color.brand }} />}
    </View>
  );
  const body = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Txt weight="500" color={done ? color['ink-2'] : color.ink} textStyle={{ fontSize: 16, lineHeight: 22 }}>{step.title}</Txt>
      {!!step.sub && <Txt color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18, marginTop: 2 }}>{step.sub}</Txt>}
      {action && <Button label={action} variant="primary" onPress={onPress} style={{ marginTop: 12 }} />}
    </View>
  );
  const row = { flexDirection: 'row' as const, alignItems: 'flex-start' as const, gap: 12, paddingVertical: 12, borderTopWidth: first ? 0 : 1, borderTopColor: color.rule };
  // The next step is pressed through its button; the other rows are pressed whole.
  if (hasButton) return <View testID={`setup-step-${step.key}`} style={row}>{dot}{body}</View>;
  return (
    <Press testID={`setup-step-${step.key}`} onPress={onPress} style={row}>
      {dot}
      {body}
      {done && step.value ? <Txt weight="500" color={color['ink-2']} textStyle={{ fontSize: 14, lineHeight: 22 }}>{step.value}</Txt> : <View style={{ marginTop: 1 }}><RowChevron /></View>}
    </Press>
  );
}
