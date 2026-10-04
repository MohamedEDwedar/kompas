import { create } from 'zustand';
import { getDb } from '@/data/db';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import type { CapturedImage } from '@/integrations/receipts/capture';
import { ModelError } from '@/integrations/model';
import { deleteReceiptPhotos } from '@/integrations/images/registry';
import { runReceiptPipeline, PipelineError, type ScanStep } from '@/services/receipts/ReceiptPipeline';

export type ScanState =
  | { phase: 'idle' }
  | { phase: 'captured'; images: CapturedImage[] }
  | { phase: 'processing'; step: ScanStep; images: CapturedImage[] }
  | { phase: 'review'; receiptId: number }
  | { phase: 'failed'; step: ScanStep; reason: string; images: CapturedImage[] };

// A running, failed or just-finished live scan replaces the camera on /scan (the route and Shell's status
// strip). `review` belongs here too: the processing frame is what carries the owner to the new receipt.
export const isLiveScanFrame = (phase: ScanState['phase']) => phase === 'processing' || phase === 'failed' || phase === 'review';

// The i18n id for a failed scan: what the owner can do about it.
export function failureText(e: unknown): string {
  const cause = e instanceof PipelineError ? e.cause : e;
  if (cause instanceof ModelError) {
    if (cause.code === 'not-configured') return 'set-up-a-provider-and-api-key-first';
    if (cause.code === 'no-vision') return 'this-model-cannot-read-photos-choose-another-mod';
    if (cause.code === 'network' || cause.code === 'rate-limit' || cause.code === 'auth') return 'provider-not-reachable';
  }
  return 'couldn-t-read-the-receipt-try-a-sharper-photo';
}

// The live scan (outside demo): photos taken so far → the pipeline's steps → the review screen, or the
// failed frame with the photos kept for "Opnieuw". The demo's ?state=processing|failed frames don't use it.
// Bumped by every start and reset: a run that was cancelled (Annuleren) meanwhile drops its result.
let run = 0;
let controller: AbortController | null = null;
export const useScanFlow = create<ScanState & { addImage(i: CapturedImage): void; start(images: CapturedImage[]): Promise<void>; reset(): void; cancel(): void }>((set, get) => ({
  phase: 'idle',
  addImage: (i) => {
    const s = get();
    set({ phase: 'captured', images: [...(s.phase === 'captured' ? s.images : []), i] });
  },
  start: async (more) => {
    const s = get();
    const images = [...(s.phase === 'captured' ? s.images : []), ...more];
    const mine = ++run;
    controller?.abort();
    const mineCtl = (controller = new AbortController());
    set({ phase: 'processing', step: 'reading', images });
    try {
      const r = await runReceiptPipeline(getDb(), images, getClock()(), (step) => { if (mine === run) set({ phase: 'processing', step, images }); }, { signal: mineCtl.signal });
      if (mine === run) set({ phase: 'review', receiptId: r.receiptId });
    } catch (e) {
      log.error('scan failed', String(e));
      if (mine === run) set({ phase: 'failed', step: e instanceof PipelineError ? e.step : 'reading', reason: failureText(e), images });
    }
  },
  // Back to the camera with the photos still on disk (a finished scan, or a manual entry that keeps the first photo).
  reset: () => { run++; controller?.abort(); set({ phase: 'idle' }); },
  // Annuleren: the running scan is stopped (it stores nothing) and the photos of this scan are deleted.
  cancel: () => {
    const s = get();
    run++;
    controller?.abort();
    set({ phase: 'idle' });
    if (s.phase === 'captured' || s.phase === 'processing' || s.phase === 'failed') void deleteReceiptPhotos(...s.images.map((i) => i.path));
  },
}));
