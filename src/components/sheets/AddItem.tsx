import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { List } from '../List';
import { ProductRow } from '../ProductRow';
import { SearchField } from '../SearchField';
import { Stepper, type Unit } from '../Stepper';
import { Switch } from '../Switch';
import { useSheetSticky } from '../Sheet';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { DEMO_ADD } from '@/data/demo/listDetail';
import { useListDetail } from '@/hooks/useListDetail';
import { useItemCandidates } from '@/hooks/useItemCandidates';
import type { CandidateView } from '@/services/shopping/candidates';
import { boughtParts, nameOf } from '@/lib/listText';
import { log, safeErr } from '@/lib/log';
import { t, tr } from '@/i18n';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/AddItem: smart search over what the owner bought before (names in any
// language, recent first). A row adds that product and remembers the words as the owner's; "keep my words" adds the text
// as it is; Add lets Kompas decide (a remembered or sure match links, an unsure one asks which product). Quantity, unit and
// "always" apply to whichever way it is added. Over Today in the demo it shows the frame's own "melk".
type Row = CandidateView & { icon?: 'drop' | 'cart' | 'heart' };

export function AddItem({ listId }: { listId?: number } = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, openSheet, showToast } = useOverlay();
  const d = useListDetail(String(listId ?? ''));
  const [text, setText] = useState(demo ? DEMO_ADD.typed : '');
  const [qty, setQty] = useState(1);
  const [unit, setUnit] = useState<Unit | null>(null);
  const [always, setAlways] = useState(false);
  const real = useItemCandidates(text);
  const rows: Row[] = demo ? (text.trim() ? DEMO_ADD.candidates : []) : real;
  const words = text.trim();
  const opts = { qty, unit, always };
  const [busy, setBusy] = useState(false);
  const going = useRef(false); // a ref too: two taps in one frame both see busy === false
  const added = () => { closeSheet(); showToast(tr('Added to the list', lang)); };
  const failed = (e: unknown) => { log.error('addItem failed', safeErr(e)); showToast(t('couldn-t-save-try-again', lang)); };
  const run = <T,>(job: () => Promise<T>, done: (r: T) => void) => {
    if (going.current) return;
    going.current = true; setBusy(true);
    job().then(done, failed).finally(() => { going.current = false; setBusy(false); });
  };

  const pick = (c: Row) => { if (demo) return added(); run(() => d.addProduct(c, words, opts), added); };
  const keep = () => { if (demo) return added(); run(() => d.addFree(words, opts), added); };
  const submit = () => {
    if (demo) return added();
    if (!words || !listId) return;
    run(() => d.add(words, opts), (r) => {
      if (r.kind === 'pick') openSheet('pick-product', { listId, itemId: r.itemId, typed: words, options: r.options });
      else added();
    });
  };

  useSheetSticky(<Button label={t('add', lang)} variant="primary" disabled={busy || (!demo && !words)} onPress={submit} />);

  return (
    <>
      <Txt style="title">{tr('Add an item', lang)}</Txt>
      <View style={{ marginTop: 12 }}><SearchField value={text} onChange={setText} placeholder="" autoFocus={!demo} label={tr('Add an item', lang)} onSubmit={submit} /></View>
      {rows.length > 0 && <Txt style="small" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{tr('From what you bought before', lang)}</Txt>}
      {words.length > 0 && (
        <View style={{ marginTop: 4 }}>
          <List>
            {[
              ...rows.map((c) => (
                <ProductRow key={c.productId} testID={`candidate-${c.productId}`} name={nameOf({ text: c.canonicalName, ...c }, lang)} parts={boughtParts(c, 'last bought', lang)} icon={c.icon ?? 'cart'} color={c.categoryKey ? categoryColor(c.categoryKey) : color['ink-2']} onPress={() => pick(c)} />
              )),
              <ProductRow key="keep" testID="keep-words" two={false} name={tr('None of these: keep my words', lang)} parts={[words]} icon="plus" color={color['ink-2']} onPress={keep} />,
            ]}
          </List>
        </View>
      )}
      <FieldShell label={tr('Quantity', lang)}><Stepper qty={qty} unit={unit} onQty={setQty} onUnit={setUnit} /></FieldShell>
      <Switch value={always} onChange={setAlways} label={tr('Always on this list', lang)} sub={<Txt style="small" color={color['ink-2']}>{tr('Returns every time the list renews', lang)}</Txt>} />
    </>
  );
}
