import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { demoAsked, type AffordFrame } from '@/data/demo/afford';
import { parseWhen } from '@/engine/affordText';
import type { SplitChoice } from '@/engine/afford';
import { affordLines } from '@/hooks/affordLines';
import { useAffordAnswer, useAffordView } from '@/hooks/useAfford';
import { useBuy, useSaveAffordWish, useSavePlannedWish, useUndoBought } from '@/hooks/usePlanWrites';
import { t } from '@/i18n';
import { useClock } from '@/lib/clock';
import { amsterdamDay, formatWeekdayDay } from '@/lib/dates';
import { log } from '@/lib/log';
import { prefillAmount } from '@/lib/money';
import { useTheme } from '@/lib/theme';
import { runAppSync } from '@/services/sync/appSync';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { AmountInput, textToCents } from '../AmountInput';
import { Button } from '../Button';
import { FieldShell, TextField } from '../primitives/Field';
import { Txt } from '../primitives/Txt';
import { Segmented } from '../Segmented';
import { useSheetSticky } from '../Sheet';
import { Switch } from '../Switch';
import { AffordNeed, Verdict } from '../Verdict';

// Sheet/Afford and its states (prototype shell-sheets.html, UI spec 5.12): what, how much, when; the answer follows every key and is worked out in memory. There is
// none while the figures are read or could not be read, and none on a day that was not understood. Never logged: the name, the amount and the day.

const MODES = ['equal', 'income', 'custom'] as const;
const PAUSE_MS = 500;
/** What the first button does. It belongs to the answer; null: only Close. */
type Act = 'bought' | 'wish' | 'goal' | 'income' | 'statement' | 'update' | 'reconnect' | 'retry' | null;
const NEEDS = { none: 'statement', live: 'update', ended: 'reconnect' } as const;
const LABEL: Record<NonNullable<Act>, string> = {
  bought: 'i-bought-it', wish: 'save-as-wish', goal: 'save-as-a-savings-goal', income: 'add-your-income', statement: 'import-bank-statement', update: 'update-now', reconnect: 'reconnect', retry: 'try-again',
};
/** A longer label takes two thirds of the row, as in the frames: at half of it "Ik heb het gekocht" breaks over two lines. */
const LONG = 15;

/** The value once it has not changed for a while; the first one at once. */
function useSettled<T>(value: T): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (value === settled) return;
    const id = setTimeout(() => setSettled(value), PAUSE_MS);
    return () => clearTimeout(id);
  }, [value, settled]);
  return settled;
}

interface AffordProps { label?: string; amountText?: string; frame?: AffordFrame }
/** `label`, `amountText`: shared from a shop or a browser; another share while the sheet is open starts it again. `frame`: a frame of the demo. */
export function Afford(props: AffordProps = {}) {
  return <Form key={JSON.stringify(props)} {...props} />;
}

function Form({ label, amountText, frame }: AffordProps) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const router = useRouter();
  const openSheet = useOverlay((s) => s.openSheet), closeSheet = useOverlay((s) => s.closeSheet);
  const showToast = useOverlay((s) => s.showToast), hideToast = useOverlay((s) => s.hideToast);
  const today = amsterdamDay(useClock());
  const saveWish = useSaveAffordWish(), savePlan = useSavePlannedWish(), buy = useBuy(), undo = useUndoBought();

  // Outside the demo the fields start empty, or with what was shared.
  const [asked] = useState(() => {
    const d = demo && label == null && amountText == null ? demoAsked(frame) : null, text = (cents?: number) => (cents == null ? '' : prefillAmount(cents, { lang, whole: true }));
    return { name: label ?? d?.name ?? '', amount: amountText ?? text(d?.amountCents), when: d?.when ?? '', split: d?.split ?? null, mine: text(d?.yourCents) };
  });
  const [name, setName] = useState(asked.name);
  const [nameless, setNameless] = useState(false);
  const [cents, setCents] = useState(() => textToCents(asked.amount, lang));
  const [whenText, setWhenText] = useState(asked.when);
  const [shared, setShared] = useState(asked.split != null);
  const [mode, setMode] = useState<(typeof MODES)[number]>(asked.split ?? 'equal');
  const [mine, setMine] = useState(() => textToCents(asked.mine, lang));

  const when = useMemo(() => parseWhen(whenText, today), [whenText, today]);
  const choice = useMemo((): SplitChoice | null => (!shared ? null : mode === 'custom' ? { mode, yourCents: mine ?? 0 } : { mode }), [shared, mode, mine]);
  const state = useAffordView(when.understood ? when.on : null, frame), { view } = state;
  const answer = useAffordAnswer(state, when.understood ? cents : null, choice, name), result = answer?.result;
  const lines = useMemo(() => (answer && view?.ready ? affordLines(answer.result, { lang, today: view.today, day: view.day, fellBack: answer.fellBack, savingCents: answer.saving?.monthlyCents }) : []), [answer, view, lang]);

  const need = view && !view.ready ? view : null;
  const blocked: Act = state.status === 'error' ? 'retry' : need?.missing === 'income' ? 'income' : need?.missing === 'balance' ? NEEDS[need.bank] : null;
  // "Save as wish" stands on every answer (C-64), but for a thing that has a saving plan: that is a wish already, and a second one would be counted beside it.
  const own = !!answer?.saving;
  const offer: Act = !result || !view?.ready ? null : result.answer === 'yes' && view.day === view.today ? 'bought' : own ? null : result.plan ? 'goal' : 'wish';
  const also = !own && (offer === 'bought' || offer === 'goal');
  // The buttons do not jump while the owner types: another one comes after a pause, and until then the one that is there does nothing.
  const settled = useSettled(offer), alsoSettled = useSettled(also), act = blocked ?? (state.status === 'ready' && need ? null : settled);
  const unread = useSettled(whenText) === whenText && !when.understood;

  const busy = useRef(false);
  const [updating, setUpdating] = useState(false);
  const off = blocked ? updating : act !== offer;
  const isOpen = () => useOverlay.getState().sheet?.id === 'afford';

  async function save(kind: 'bought' | 'wish' | 'goal') {
    if (busy.current || !answer || !result || !view?.ready || cents == null) return;
    const what = name.trim();
    if (!what) { // the field can be out of sight, above a long answer or the keyboard
      setNameless(true);
      return showToast(t('enter-a-name', lang));
    }
    busy.current = true;
    const yourCents = answer.yourCents < cents ? answer.yourCents : null;
    try {
      if (kind === 'bought') {
        const bought = demo ? null : await buy.mutateAsync({ label: what, amountCents: cents, yourCents, goalId: answer.saving?.id });
        const onPress = () => {
          hideToast();
          if (bought) undo.mutateAsync(bought).catch((e) => { log.error('afford.undo failed', e instanceof Error ? e.name : 'Error'); showToast(t('couldn-t-save-try-again', lang)); });
        };
        showToast(t('taken-off-left-to-spend', lang), { label: t('undo', lang), onPress });
      } else if (kind === 'wish') {
        if (!demo) await saveWish.mutateAsync({ label: what, amountCents: cents, yourCents, from: { answer: result.answer, fitsOn: result.fitsOn, day: view.day } });
        showToast(t('saved-as-a-wish', lang));
      } else if (result.plan) {
        if (!demo) await savePlan.mutateAsync({ label: what, fullCents: cents, yourCents: answer.yourCents, plan: result.plan });
        showToast(t('saved-as-a-savings-goal', lang));
      }
      if (isOpen()) closeSheet();
    } catch (e) {
      log.error('afford.save failed', e instanceof Error ? e.name : 'Error');
      showToast(t('couldn-t-save-try-again', lang));
    } finally {
      busy.current = false;
    }
  }

  async function update() {
    if (demo) return closeSheet();
    if (busy.current) return;
    busy.current = true;
    setUpdating(true);
    try {
      const s = await runAppSync('manual'), bank = s.steps.find((x) => x.name === 'bank')?.status;
      if (bank === 'cap') showToast(t('bank-limit-reached-again-tomorrow', lang));
      else if (bank === 'error') showToast(t('kompas-could-not-work-this-out-try-again', lang)); // without internet, or the bank refused
    } catch (e) {
      log.error('afford.update failed', e instanceof Error ? e.name : 'Error');
      showToast(t('kompas-could-not-work-this-out-try-again', lang));
    } finally {
      busy.current = false;
      setUpdating(false);
    }
  }

  const go = (route: '/settings/sources/import' | '/settings/sources/banks') => { closeSheet(); router.push(route); };
  function press() {
    if (off || act == null) return;
    if (act === 'retry') return state.retry();
    if (act === 'income') return openSheet('income');
    if (act === 'statement') return go('/settings/sources/import');
    if (act === 'reconnect') return go('/settings/sources/banks');
    return void (act === 'update' ? update() : save(act));
  }

  const close = <Button label={t('close', lang)} variant="secondary" onPress={closeSheet} />;
  const wishToo = act != null && !blocked && alsoSettled;
  useSheetSticky(act == null ? close : (
    <>
      <View style={{ flexDirection: 'row', gap: 12, marginTop: wishToo ? 0 : 16 }}>
        <View style={{ flex: t(LABEL[act], lang).length > LONG ? 2 : 1 }}><Button label={t(LABEL[act], lang)} variant="primary" onPress={press} disabled={off} /></View>
        <View style={{ flex: 1 }}>{close}</View>
      </View>
      {wishToo && <Button label={t('save-as-wish', lang)} variant="text" style={{ width: '100%', marginTop: 8 }} disabled={off || !also} onPress={() => { void save('wish'); }} />}
    </>
  ));

  if (need && need.missing !== 'date') return <><Txt style="title">{t('can-i-afford-it', lang)}</Txt><AffordNeed view={need} /></>;
  const dayNote = !whenText.trim() ? null
    : when.understood ? (when.on == null ? null : when.on < today ? t('that-day-has-passed-so-this-is-for-today', lang) : formatWeekdayDay(when.on, lang, undefined, when.on.slice(0, 4) !== today.slice(0, 4)))
    : unread ? t(when.tooFar ? 'choose-a-date-within-a-year' : 'we-could-not-read-that-date-try-12-dec-or-next-s', lang) : null;
  return (
    <>
      <Txt style="title">{t('can-i-afford-it', lang)}</Txt>
      <TextField label={t('what-is-it', lang)} value={name} onChangeText={(v) => { setName(v); setNameless(false); }} error={nameless ? t('enter-a-name', lang) : null} />
      <FieldShell label={t('how-much', lang)}>
        <AmountInput valueCents={cents} initialText={asked.amount} onChange={setCents} label={t('how-much', lang)} />
      </FieldShell>
      <TextField label={t('when-optional', lang)} value={whenText} onChangeText={setWhenText} placeholder={t('this-saturday-in-march', lang)} />
      {dayNote && <Txt style="meta" color={when.understood ? color['ink-2'] : color.over} textStyle={{ marginTop: 6, marginHorizontal: 4 }}>{dayNote}</Txt>}
      {state.split && (
        <>
          <View style={{ marginTop: 8 }}><Switch value={shared} onChange={setShared} label={t('shared-with-my-partner', lang)} /></View>
          {shared && <View style={{ marginTop: 4 }}><Segmented options={['50 / 50', t('by-income', lang), t('your-share', lang)]} value={MODES.indexOf(mode)} onChange={(i) => setMode(MODES[i])} /></View>}
          {shared && mode === 'custom' && <FieldShell label={t('your-share', lang)}><AmountInput valueCents={mine} initialText={asked.mine || undefined} onChange={setMine} label={t('your-share', lang)} /></FieldShell>}
        </>
      )}
      {state.status === 'error' && <Txt textStyle={{ marginTop: 20 }}>{t('kompas-could-not-work-this-out-try-again', lang)}</Txt>}
      {result && <Verdict word={result.answer} lines={lines} />}
      {offer === 'wish' && result?.answer !== 'yes' && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('save-it-as-a-wish-and-we-remind-you-when-it-fits', lang)}</Txt>}
    </>
  );
}
