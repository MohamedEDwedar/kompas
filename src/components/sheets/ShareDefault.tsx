import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Button } from '../Button';
import { MemberPercents, partFits, PartnerPart, percentsOf } from '../PartnerPart';
import { LtrText } from '../primitives/LtrText';
import { Txt } from '../primitives/Txt';
import { Segmented } from '../Segmented';
import { useSheetSticky } from '../Sheet';
import { validateSplit, type SplitMode } from '@/engine/split';
import { useShareDefaults } from '@/hooks/useShareDefaults';
import { useShareSplitSetup } from '@/hooks/useShareSplit';
import { log } from '@/lib/log';
import { useTheme } from '@/lib/theme';
import { localizeText, t, trStored } from '@/i18n';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const MODES: SplitMode[] = ['equal', 'income', 'custom'];

// prototype/parts/areas/settings-sheets.html Sheet/ShareDefault (Clarity C8): how one category starts. 50 / 50 is what everything starts with, so saving that takes the default away.
export function ShareDefault({ categoryKey = 'childcare', label = 'Childcare' }: { categoryKey?: string; label?: string }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, radius } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const { rows, set } = useShareDefaults();
  const setup = useShareSplitSetup().data;
  const saved = rows?.find((r) => r.key === categoryKey)?.split;
  const [picked, setPicked] = useState<SplitMode | null>(null);
  const mode = picked ?? saved?.mode ?? 'equal';
  const me = setup?.me ?? '', members = setup?.members ?? [], others = members.filter((m) => m.id !== me);
  const partner = others.length === 1 ? others[0] : null;
  const before = saved?.mode === 'custom' ? saved.percents : {};
  const [part, setPart] = useState<number | null | undefined>(undefined); // the partner's; undefined: not touched
  const [typed, setTyped] = useState<Record<string, string> | null>(null);
  const theirs = part !== undefined ? part : partner ? before[partner.id] ?? 50 : null;
  const texts = typed ?? Object.fromEntries(Object.entries(before).map(([id, p]) => [id, String(p)]));
  const percents = percentsOf(me, partner?.id ?? null, theirs, members.map((m) => m.id), texts);
  const valid = mode !== 'custom' || ((!partner || partFits(theirs)) && validateSplit({ mode, percents }, members.map((m) => m.id)) === 'ok');

  const saving = useRef(false);
  async function onSave() {
    if (saving.current) return;
    saving.current = true;
    try {
      if (!demo) await set(categoryKey, mode === 'equal' ? null : mode === 'custom' ? { mode, percents } : { mode });
      closeSheet();
      showToast(t('saved', lang));
    } catch (e) {
      log.warn('share: default failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(t('couldn-t-save-try-again', lang));
    } finally { saving.current = false; }
  }
  useSheetSticky(<Button label={t('save', lang)} variant="primary" disabled={!valid || !setup} onPress={() => { void onSave(); }} />);
  if (!rows || !setup) return null;

  return (
    <>
      <Txt style="title">{trStored(label, lang)}</Txt>
      <View style={{ marginTop: 16 }}><Segmented options={['50 / 50', t('by-income', lang), t('custom', lang)]} value={MODES.indexOf(mode)} onChange={(i) => setPicked(MODES[i])} /></View>
      {mode === 'custom' && partner && <PartnerPart name={trStored(partner.name, lang)} amountCents={null} percent={theirs} onChange={setPart} />}
      {mode === 'custom' && !partner && <MemberPercents me={me} members={members} texts={texts} percents={percents} valid={valid} onChange={(id, v) => setTyped({ ...texts, [id]: v })} />}
      {mode === 'custom' && partner && valid && (
        <View style={{ marginTop: 16, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: color.paper, borderRadius: radius.card }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
            <Txt style="meta" color={color['ink-2']}>{t('your-share', lang)}</Txt>
            <LtrText style="amount">{localizeText(`${Math.round(percents[me] * 100) / 100} %`, lang)}</LtrText>
          </View>
        </View>
      )}
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('this-only-fills-in-the-split-nothing-is-shared-b', lang)}</Txt>
    </>
  );
}
