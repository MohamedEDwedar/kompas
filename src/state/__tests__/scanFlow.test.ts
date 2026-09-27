import { LlmError } from '@/integrations/llm/openaiCompatible';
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
  mockRun.mockRejectedValueOnce(new PipelineError('reading', new LlmError('no-vision')));
  await useScanFlow.getState().start([img(1)]);
  expect(useScanFlow.getState()).toMatchObject({ phase: 'failed', step: 'reading', reason: 'dit-model-kan-geen-foto-s-lezen-kies-een-ander-m', images: [img(1)] });
  useScanFlow.getState().reset();
  expect(useScanFlow.getState().phase).toBe('idle');
});

test('failureText names the cause the owner can act on', () => {
  expect(failureText(new PipelineError('reading', new LlmError('not-configured')))).toBe('stel-eerst-een-aanbieder-en-api-sleutel-in');
  expect(failureText(new PipelineError('reading', new LlmError('network')))).toBe('aanbieder-niet-bereikbaar');
  expect(failureText(new PipelineError('reading', new LlmError('schema')))).toBe('kon-de-bon-niet-lezen-probeer-een-scherpere-foto');
  expect(failureText(new Error('x'))).toBe('kon-de-bon-niet-lezen-probeer-een-scherpere-foto');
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
