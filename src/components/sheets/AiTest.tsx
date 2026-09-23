import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { LtrText } from '../primitives/LtrText';
import { KvRow } from '../KvRow';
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
import { expectedCategory } from '@/i18n/compose';

// prototype/parts/5b-extra-sheets.html:119-131 Sheet/AiTest's three misclassified rows — its own fixed
// demo content, not derived from useAiSettings (no misclassified-rows shape there).
const MISCLASSIFIED = [
  { name: 'Bakkerij Van Dijk', got: 'Boodschappen', expected: 'Koffie & snacks' },
  { name: 'Q-Park', got: 'Overig', expected: 'Vervoer' },
  { name: 'Etos', got: 'Boodschappen', expected: 'Verzorging' },
];

export function AiTest() {
  const lang = useSession((s) => s.lang);
  const { color, radius } = useTheme();
  const { closeSheet } = useOverlay();

  const demo = useSession((s) => s.demo);
  useSheetSticky(<Button label={t('sluiten', lang)} variant="secondary" onPress={closeSheet} />);

  // Outside demo no test can run: the API key is only stored from Phase 1 (SecureStore) and so is the
  // eval (runEval, Phase 1 Task 9). The sheet shows the not-configured state, never a result (closeout C).
  if (!demo) {
    return (
      <>
        <Txt style="title">{t('test-categoriseren', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('stel-eerst-een-aanbieder-en-api-sleutel-in', lang)}</Txt>
      </>
    );
  }

  return (
    <>
      <Txt style="title">{t('test-categoriseren', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>
        {t('deepseek-deepseek-chat-50-transacties-uit-de-tes', lang)}
      </Txt>

      {/* prototype's `.card{background:var(--color-paper);box-shadow:none}` inline override — a
          paper-bg, shadow-less card, unlike Card.tsx's default sheet-bg + shadow. */}
      <View style={{ marginTop: 16, backgroundColor: color.paper, borderRadius: radius.card, paddingVertical: 14, paddingHorizontal: 16 }}>
        <KvRow k={<LtrText style="amount-l">94 %</LtrText>} v={<Chip variant="status" status="fine" sm label={t('goed', lang)} />} />
        <Txt style="meta" color={color['ink-2']}>{t('47-van-50-juist-1-8-s-gemiddeld-eur-0-002-per-10', lang)}</Txt>
      </View>

      <SectionHeader title={t('fout-ingedeeld', lang)} />
      <List>
        {MISCLASSIFIED.map((row) => (
          <ListRow key={row.name} title={row.name} sub={expectedCategory(row.got, row.expected, lang)} />
        ))}
      </List>
    </>
  );
}
