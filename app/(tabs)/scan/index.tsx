import { useSession } from '@/state/session';
import { ScanCamera } from '@/screens/ScanCamera';
import { ScanProcessing } from '@/screens/ScanProcessing';

// routes.json's scan-camera/scan-processing/scan-failed all serve this one route, switched on
// session.state (?state=processing|failed — src/data/demo/states.ts already treats both as no-op
// demo-data states, "the screens read session.state", task-10-brief.md's Step 1).
export default function Screen() {
  const state = useSession((s) => s.state);
  if (state === 'processing') return <ScanProcessing />;
  if (state === 'failed') return <ScanProcessing failed />;
  return <ScanCamera />;
}
