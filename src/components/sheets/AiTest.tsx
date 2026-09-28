import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { LtrText } from '../primitives/LtrText';
import { Chip } from '../Chip';
import { List } from '../List';
import { ListRow } from '../ListRow';
import { Button } from '../Button';
import { SectionHeader } from '../SectionHeader';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { expectedCategory, evalSummary } from '@/i18n/compose';
import { tr } from '@/i18n';
import { SyncStatus } from '../SyncStatus';
import { useAiTest } from '@/hooks/useAiTest';
import { presets } from '@/integrations/llm/providers';
import { keyForCategoryName } from '@/integrations/llm/prompts/categorise.v1';
import taxonomy from '@/data/seed/taxonomy.json';
import { formatPercent } from '@/lib/money';

// prototype/parts/5b-extra-sheets.html:119-131 Sheet/AiTest's three misclassified rows — its own fixed
// demo content, not derived from useAiSettings (no misclassified-rows shape there).
const MISCLASSIFIED = [
  { name: 'Bakkerij Van Dijk', got: 'Groceries', expected: 'Coffee & snacks' },
  { name: 'Q-Park', got: 'Other', expected: 'Transport' },
  { name: 'Etos', got: 'Groceries', expected: 'Personal care' },
];

export function AiTest() {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const demo = useSession((s) => s.demo);
  const run = useAiTest();
  useSheetSticky(<Button label={t('close', lang)} variant="secondary" onPress={closeSheet} />);

  // Demo: the prototype's own result (sh-ai-test).
  if (demo) {
    return (
      <AiTestResult
        meta={t('deepseek-deepseek-chat-50-transactions-from-the-', lang)}
        pct={94}
        summary={t('47-of-50-correct-1-8-s-average-eur-0-002-per-100', lang)}
        wrong={MISCLASSIFIED.map((r) => ({ name: r.name, line: expectedCategory(r.got, r.expected, lang) }))}
      />
    );
  }
  if (run.state === 'running') {
    return (
      <>
        <Txt style="title">{t('test-categorise', lang)}</Txt>
        <View style={{ marginTop: 12 }}><SyncStatus state="syncing" text={t('testing', lang)} /></View>
      </>
    );
  }
  if (run.state === 'error') {
    const line = run.code === 'not-configured' ? 'set-up-a-provider-and-api-key-first' : run.code === 'auth' ? 'key-not-accepted' : 'provider-not-reachable';
    return (
      <>
        <Txt style="title">{t('test-categorise', lang)}</Txt>
        <Txt style="meta" color={run.code === 'not-configured' ? color['ink-2'] : color.over} textStyle={{ marginTop: 4 }}>{t(line, lang)}</Txt>
      </>
    );
  }
  const r = run.result;
  const provider = presets().find((p) => p.id === run.config.providerId);
  return (
    <AiTestResult
      meta={`${provider?.displayName ?? run.config.providerId} · ${run.config.model}`}
      pct={Math.round((r.correct / r.total) * 100)}
      summary={evalSummary(r.correct, r.total, r.avgMs, r.costPer100, lang)}
      wrong={r.wrong.map((w) => ({ name: w.name, line: expectedCategory(categoryLabel(w.got), categoryLabel(w.expected), lang) }))}
    />
  );
}

// The model answers in the prompt's English category names; the sheet shows the owner's own category labels.
function categoryLabel(name: string): string {
  const key = keyForCategoryName(name);
  return key ? taxonomy.find((c) => c.key === key)?.name ?? name : name;
}

function AiTestResult({ meta, pct, summary, wrong }: { meta: string; pct: number; summary: string; wrong: { name: string; line: string }[] }) {
  const lang = useSession((s) => s.lang);
  const { color, radius } = useTheme();
  // ≥ 90 % good, ≥ 75 % fair, below that poor (the chip's status colour follows).
  const status = pct >= 90 ? 'fine' : pct >= 75 ? 'tight' : 'over';
  return (
    <>
      <Txt style="title">{t('test-categorise', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{meta}</Txt>

      {/* prototype's `.card{background:var(--color-paper);box-shadow:none}` inline override — a
          paper-bg, shadow-less card, unlike Card.tsx's default sheet-bg + shadow. */}
      <View style={{ marginTop: 16, backgroundColor: color.paper, borderRadius: radius.card, paddingVertical: 14, paddingHorizontal: 16 }}>
        {/* `.kv{align-items:baseline}`: the sm chip's text sits on the amount-l baseline, 11 px below the row top
            (measured in the prototype), which also makes the row 33 px. react-native-web does not align a
            chip View to a text baseline, so the offset is set directly. */}
        <View testID="ai-score" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, minHeight: 32 }}>
          <LtrText style="amount-l">{formatPercent(pct, { lang })}</LtrText>
          <View style={{ marginTop: 11 }}><Chip variant="status" status={status} sm label={t(status === 'fine' ? 'good' : status === 'tight' ? 'fair' : 'poor', lang)} /></View>
        </View>
        <Txt style="meta" color={color['ink-2']}>{summary}</Txt>
      </View>

      {wrong.length > 0 && (
        <>
          <SectionHeader title={t('misclassified', lang)} />
          {/* Two-line rows outgrow the 56 px min-height, so each divider adds a pixel (List autoHeight). */}
          <List autoHeight>
            {wrong.map((row) => (
              <ListRow key={row.name} title={row.name} sub={row.line} />
            ))}
          </List>
        </>
      )}
    </>
  );
}
