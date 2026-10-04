import { ModelError } from '@/integrations/model';
import { PipelineError } from '@/services/receipts/ReceiptPipeline';
import { useScanFlow, failureText } from '../scanFlow';

const mockRun = jest.fn();
jest.mock('@/services/receipts/ReceiptPipeline', () => ({ ...jest.requireActual('@/services/receipts/ReceiptPipeline'), runReceiptPipeline: (...a: unknown[]) => mockRun(...a) }));
jest.mock('@/data/db', () => ({ getDb: () => ({}) }));

const img = (n: number) => ({ uri: `file:///r${n}.jpg`, path: `receipts/2026/r${n}.jpg`, width: 1200, height: 1600 });
beforeEach(() => { mockRun.mockReset(); useScanFlow.getState().reset(); });

test('a second photo is kept; start runs the pipeline over both and ends on review', async () => {
  const seen: string[] = [];
  mockRun.mockImplementation(async (_db, images, _now, onStep) => { seen.push(images.length); onStep('reading'); seen.push(useScanFlow.getState().phase === 'processing' ? (useScanFlow.getState() as any).step : '-'); onStep('linking'); return { receiptId: 7, status: 'parsed', transactionId: 3 }; });
  useScanFlow.getState().addImage(img(1));
  expect(useScanFlow.getState()).toMatchObject({ phase: 'captured', images: [img(1)] });
  await useScanFlow.getState().start([img(2)]);
  expect(seen).toEqual([2, 'reading']);
  expect(useScanFlow.getState()).toMatchObject({ phase: 'review', receiptId: 7 });
});

test('a failure keeps the step, the reason and the photos for a retry', async () => {
  mockRun.mockRejectedValueOnce(new PipelineError('reading', new ModelError('no-vision')));
  await useScanFlow.getState().start([img(1)]);
  expect(useScanFlow.getState()).toMatchObject({ phase: 'failed', step: 'reading', reason: 'this-model-cannot-read-photos-choose-another-mod', images: [img(1)] });
  useScanFlow.getState().reset();
  expect(useScanFlow.getState().phase).toBe('idle');
});

test('failureText names the cause the owner can act on', () => {
  expect(failureText(new PipelineError('reading', new ModelError('not-configured')))).toBe('set-up-a-provider-and-api-key-first');
  expect(failureText(new PipelineError('reading', new ModelError('network')))).toBe('provider-not-reachable');
  expect(failureText(new PipelineError('reading', new ModelError('schema')))).toBe('couldn-t-read-the-receipt-try-a-sharper-photo');
  expect(failureText(new Error('x'))).toBe('couldn-t-read-the-receipt-try-a-sharper-photo');
});

test('a scan cancelled while it runs never lands on review', async () => {
  let finish!: (v: unknown) => void;
  mockRun.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
  const p = useScanFlow.getState().start([img(1)]);
  useScanFlow.getState().reset();
  finish({ receiptId: 9, status: 'parsed', transactionId: null });
  await p;
  expect(useScanFlow.getState().phase).toBe('idle');
});

// U5: Cancel stops the work and drops the photos; Retry runs the same photos again.
const mockDelete = jest.fn(async (..._p: string[]) => undefined);
jest.mock('@/integrations/images/registry', () => ({ deleteReceiptPhotos: (...p: string[]) => mockDelete(...p) }));

test('cancel aborts the running pipeline, deletes the photo files and goes idle', async () => {
  mockDelete.mockClear();
  let signal: AbortSignal | undefined;
  mockRun.mockImplementationOnce((_db, _i, _n, _s, opts) => { signal = opts.signal; return new Promise(() => {}); });
  void useScanFlow.getState().start([img(1), img(2)]);
  useScanFlow.getState().cancel();
  expect(signal?.aborted).toBe(true);
  expect(mockDelete).toHaveBeenCalledWith(img(1).path, img(2).path);
  expect(useScanFlow.getState().phase).toBe('idle');
});

test('cancel on a failed scan deletes the photos too; reset (a finished scan) keeps them', async () => {
  mockDelete.mockClear();
  mockRun.mockRejectedValueOnce(new PipelineError('reading', new ModelError('network')));
  await useScanFlow.getState().start([img(3)]);
  useScanFlow.getState().reset();
  expect(mockDelete).not.toHaveBeenCalled();
  mockRun.mockRejectedValueOnce(new PipelineError('reading', new ModelError('network')));
  await useScanFlow.getState().start([img(3)]);
  useScanFlow.getState().cancel();
  expect(mockDelete).toHaveBeenCalledWith(img(3).path);
});

test('retry runs the failed scan again over the same photos', async () => {
  mockRun.mockRejectedValueOnce(new PipelineError('reading', new ModelError('network')));
  await useScanFlow.getState().start([img(4)]);
  mockRun.mockResolvedValueOnce({ receiptId: 11, status: 'parsed', transactionId: null });
  const s = useScanFlow.getState();
  await s.start(s.phase === 'failed' ? s.images : []);
  expect(mockRun.mock.calls.at(-1)?.[1]).toEqual([img(4)]);
  expect(useScanFlow.getState()).toMatchObject({ phase: 'review', receiptId: 11 });
});
