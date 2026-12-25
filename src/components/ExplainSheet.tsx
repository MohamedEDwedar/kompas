import { View, type ViewStyle } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Button } from './Button';
import { MoneyText } from './MoneyText';
import { useSheetSticky } from './Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t } from '@/i18n';
import { nMore } from '@/i18n/compose';
import { visibleParts, type ExplainLine, type ExplainLink, type ExplainModel, type ExplainPart } from '@/engine/explain';

// Sheet/Explain (prototype sh-explain-money) and Today's Sheet/HeroExplain (sh-explain): a `.kv` row per line, each a
// link back to where its number comes from, what it is made of beneath it, then the total (Health has none), a foot row and a note.
// `model` may still be loading: Close is there already.
export function ExplainSheet({ model, onLink, onClose }: { model: ExplainModel | null | undefined; onLink: (l: ExplainLink) => void; onClose: () => void }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  useSheetSticky(<Button label={t('close', lang)} variant="secondary" onPress={onClose} />);
  if (!model) return null;

  const kv: ViewStyle = { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 };
  const rule: ViewStyle = { borderTopWidth: 1, borderTopColor: color.rule };
  // A row that opens something is a button; one without a link is plain.
  const row = (key: string, link: ExplainLink | undefined, style: ViewStyle, children: React.ReactNode) =>
    link ? <Press key={key} onPress={() => onLink(link)} style={[{ width: '100%' }, style]}>{children}</Press> : <View key={key} style={style}>{children}</View>;

  const line = (l: ExplainLine, i: number) => {
    const { shown, more } = visibleParts(l);
    // `.list > * + *`: a plain line is itself the list's child, so its rule is inside its 48; a line with parts or a quiet line sits in
    // a box of its own that carries the rule.
    const plain = !l.parts?.length && !l.details?.length && !l.aside?.length;
    const part = (key: string, p: ExplainPart) => row(key, p.link, { ...kv, minHeight: 48, paddingStart: 16 }, (
      <>
        <Txt style="meta" color={color['ink-2']} textStyle={{ flexShrink: 1 }}>{p.label}</Txt>
        <MoneyText cents={p.cents} size="meta" color={color['ink-2']} />
      </>
    ));
    return (
      <View key={l.id} style={i > 0 && !plain && rule}>
        {row('line', l.link, { ...kv, minHeight: 48, ...(i > 0 && plain && rule) }, (
          <>
            {l.sign === '−' ? (
              <View style={{ flexDirection: 'row', gap: 4, flexShrink: 1 }}>
                <Txt>{l.sign}</Txt>
                <Txt textStyle={{ flexShrink: 1 }}>{l.label}</Txt>
              </View>
            ) : <Txt textStyle={{ flexShrink: 1 }}>{l.label}</Txt>}
            <MoneyText cents={l.cents} size="m" color={color.ink} />
          </>
        ))}
        {shown.map((p, n) => part(`part${n}`, p))}
        {more > 0 && row('more', l.link, { minHeight: 48, paddingStart: 16, justifyContent: 'center' }, <Txt style="meta" weight="500" color={color.brand}>{nMore(more, lang)}</Txt>)}
        {l.aside?.map((p, n) => part(`aside${n}`, p))}
        {l.details?.length ? <View style={{ paddingBottom: 12 }}>{l.details.map((d, n) => <Txt key={n} style="meta" color={color['ink-2']}>{d}</Txt>)}</View> : null}
      </View>
    );
  };

  return (
    <>
      <Txt style="title">{model.title}</Txt>
      {model.period ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{model.period}</Txt> : null}
      <View style={{ marginTop: 12 }}>
        {model.lines.map(line)}
        {model.total ? (
          <View style={[kv, rule, { minHeight: 48 }]}>
            <Txt weight="600">{model.total.label}</Txt>
            <MoneyText cents={model.total.cents} size="m" color={color.ink} />
          </View>
        ) : null}
        {model.foot ? (
          <View style={[kv, rule, { minHeight: 40 }]}>
            <Txt style="meta" color={color['ink-2']} textStyle={{ flexShrink: 1 }}>{model.foot.label}</Txt>
            <MoneyText cents={model.foot.cents} size="meta" color={color['ink-2']} />
          </View>
        ) : null}
        {model.beside ? (
          <Press onPress={() => model.beside!.link && onLink(model.beside!.link)} hitSlop={{ top: 4, bottom: 4 }} style={[{ width: '100%' }, kv, rule, { minHeight: 40 }]}>
            <Txt style="meta" color={color['ink-2']} textStyle={{ flexShrink: 1 }}>{model.beside.label}</Txt>
            <MoneyText cents={model.beside.cents} size="meta" color={color['ink-2']} />
          </Press>
        ) : null}
      </View>
      {[model.note ?? []].flat().map((n) => <Txt key={n} style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{n}</Txt>)}
    </>
  );
}
