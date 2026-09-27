import { useSession, isScanCameraState } from '@/state/session';
import { useScanFlow, isLiveScanFrame } from '@/state/scanFlow';
import { ScanCamera } from '@/screens/ScanCamera';
import { ScanProcessing } from '@/screens/ScanProcessing';

// routes.json's scan-camera/scan-processing/scan-failed all serve this one route, switched on
// session.state (?state=processing|failed — src/data/demo/states.ts already treats both as no-op
// demo-data states, "the screens read session.state", task-10-brief.md's Step 1). isScanCameraState
// is the single "is this the plain camera state" check Shell (AppProviders.tsx) also uses. Outside demo
// a running or failed scan (Phase 4, state/scanFlow.ts) shows the same frames, live.
export default function Screen() {
  const state = useSession((s) => s.state);
  const demo = useSession((s) => s.demo);
  const phase = useScanFlow((s) => s.phase);
  if (!demo && isLiveScanFrame(phase)) return <ScanProcessing live />;
  if (isScanCameraState(state)) return <ScanCamera />;
  return state === 'failed' ? <ScanProcessing failed /> : <ScanProcessing />;
}
