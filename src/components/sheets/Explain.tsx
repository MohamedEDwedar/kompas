import { usePathname, useRouter, type Href } from 'expo-router';
import { ExplainSheet } from '../ExplainSheet';
import { useOverlay, type SheetId } from '@/state/overlay';
import { useSession } from '@/state/session';
import { leftModel, useExplain } from '@/hooks/useExplain';
import { useToday } from '@/hooks/useToday';
import { whoPays } from '@/hooks/plannedLine';
import { DEMO_ASKED } from '@/data/demo/household';
import { logicalParent } from '@/navigation/goBack';
import type { BuiltExplainKind, ExplainLink, ExplainModel, ExplainSheetProps } from '@/engine/explain';

// Sheet/Explain: one host for every kind; the opener says which (`openSheet('explain', { kind: 'left' })`, the default).
export function Explain() {
  const sheet = useOverlay((s) => s.sheet);
  const props = (sheet?.props ?? {}) as ExplainSheetProps;
  const kind = props.kind ?? 'left';
  return kind === 'left' ? <Left asked={props.asked} /> : <Figures kind={kind} props={props} />;
}

function Left({ asked }: { asked?: boolean }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { data } = useToday();
  const terms = data?.explain;
  return <Host model={terms ? leftModel(demo && asked ? { ...terms, asked: [{ name: whoPays(DEMO_ASKED), cents: DEMO_ASKED.amountCents }] } : terms, lang) : null} />;
}

function Figures({ kind, props }: { kind: BuiltExplainKind; props: ExplainSheetProps }) {
  const { data } = useExplain(kind, props);
  return <Host model={data} />;
}

function Host({ model }: { model: ExplainModel | null | undefined }) {
  const router = useRouter();
  const pathname = usePathname();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const openSheet = useOverlay((s) => s.openSheet);
  const go = (l: ExplainLink) => {
    closeSheet();
    if (!('route' in l)) return openSheet(l.sheet as SheetId, l.props);
    // The screen the sheet was opened over: closing it is the whole move (a push would stack a second copy of it).
    if (l.route === pathname) return;
    // Another tab or area root is gone to, as the menu does; anything below one is pushed.
    if (l.route === '/' || logicalParent(l.route) === '/') router.navigate(l.route as Href);
    else router.push(l.route as Href);
  };
  return <ExplainSheet model={model} onLink={go} onClose={closeSheet} />;
}
