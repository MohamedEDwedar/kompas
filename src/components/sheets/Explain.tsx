import { useRouter } from 'expo-router';
import { ExplainSheet } from '../ExplainSheet';
import { useOverlay, type SheetId } from '@/state/overlay';
import { useSession } from '@/state/session';
import { leftModel, useExplain } from '@/hooks/useExplain';
import { useToday } from '@/hooks/useToday';
import type { ExplainLink, ExplainModel } from '@/engine/explain';

// Sheet/Explain: one host for every kind; the opener says which (`openSheet('explain', { kind: 'left' })`, the default).
export function Explain() {
  const sheet = useOverlay((s) => s.sheet);
  const props = sheet?.props ?? {};
  const kind = String(props.kind ?? 'left');
  return kind === 'left' ? <Left /> : <Figures kind={kind} props={props} />;
}

function Left() {
  const lang = useSession((s) => s.lang);
  const { data } = useToday();
  return <Host model={data?.explain ? leftModel(data.explain, lang) : null} />;
}

function Figures({ kind, props }: { kind: string; props: Record<string, unknown> }) {
  const { data } = useExplain(kind, props);
  return <Host model={data} />;
}

function Host({ model }: { model: ExplainModel | null | undefined }) {
  const router = useRouter();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const openSheet = useOverlay((s) => s.openSheet);
  const go = (l: ExplainLink) => {
    closeSheet();
    if ('route' in l) router.push(l.route as never);
    else openSheet(l.sheet as SheetId, l.props);
  };
  return <ExplainSheet model={model} onLink={go} onClose={closeSheet} />;
}
