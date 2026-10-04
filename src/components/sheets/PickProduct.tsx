import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Button } from '../Button';
import { List } from '../List';
import { ProductRow } from '../ProductRow';
import { useSheetSticky } from '../Sheet';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { DEMO_PICK } from '@/data/demo/listDetail';
import { useListDetail } from '@/hooks/useListDetail';
import type { CandidateView } from '@/services/shopping/candidates';
import { boughtParts, nameOf } from '@/lib/listText';
import { log } from '@/lib/log';
import { t, tr } from '@/i18n';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/PickProduct: Kompas is only fairly sure what a typed word means, so
// the item is on the list as the owner's words and this asks which product it is: the top three, or "none of these: keep my
// words". The choice is remembered for the word (a manual link); the item takes the product.
type Row = CandidateView & { icon?: 'cart' | 'heart' | 'drop' };

export function PickProduct({ listId, itemId, typed = DEMO_PICK.typed, options }: { listId?: number; itemId?: number; typed?: string; options?: CandidateView[] } = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const d = useListDetail(String(listId ?? ''));
  const rows: Row[] = options ?? DEMO_PICK.options;
  const [chosen, setChosen] = useState(0); // an index into rows; rows.length is "keep my words"

  const done = () => { closeSheet(); showToast(tr('Added to the list', lang)); };
  const onChoose = () => {
    const row = rows[chosen];
    if (demo || !row || itemId == null) return done(); // "keep my words": the item already is the words
    d.choose(itemId, row.productId).then(done, (e) => { log.error('pickProduct failed', String(e)); showToast(t('couldn-t-save-try-again', lang)); });
  };
  useSheetSticky(<Button label={t('choose', lang)} variant="primary" onPress={onChoose} />);

  return (
    <>
      <Txt style="title">{tr('Which product is this?', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{tr(`Kompas is not sure what "${typed}" means for you.`, lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        <List>
          {[
            ...rows.map((c, i) => (
              <ProductRow key={c.productId} testID={`pick-${c.productId}`} name={nameOf({ text: c.canonicalName, ...c }, lang)} parts={boughtParts(c, 'bought', lang)} icon={c.icon ?? 'cart'} color={c.categoryKey ? categoryColor(c.categoryKey) : color['ink-2']} selected={chosen === i} onPress={() => setChosen(i)} />
            )),
            <ProductRow key="keep" testID="pick-keep" two={false} name={tr('None of these: keep my words', lang)} parts={[typed]} icon="plus" color={color['ink-2']} selected={chosen === rows.length} onPress={() => setChosen(rows.length)} />,
          ]}
        </List>
      </View>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{tr('Kompas remembers your choice for this word.', lang)}</Txt>
    </>
  );
}
