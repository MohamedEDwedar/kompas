import { createElement, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { __setPlatformForTests } from '@/platform/registry';
import { useImport } from '../useImport';

const mockImport = jest.fn();
jest.mock('@/data/db', () => ({ getDb: () => ({}) }));
jest.mock('@/services/import/importStatements', () => ({ importStatementFiles: (...a: unknown[]) => mockImport(...a) }));
const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: new QueryClient() }, children);
const picker = (pickMany: () => Promise<unknown[]>) => __setPlatformForTests({ filePicker: { pick: async () => null, pickMany } as never });
afterEach(() => { __setPlatformForTests(); mockImport.mockReset(); });

// U4: every way an import can fail ends on a screen state, never on "reading" or a blank.
test('a file picker that throws ends in the error stage', async () => {
  picker(async () => { throw new Error('no picker'); });
  const { result } = await renderHook(() => useImport(), { wrapper });
  await act(async () => { await result.current.pick(); });
  expect(result.current.progress).toMatchObject({ stage: 'error', code: 'read' });
});

test('an import that throws (not an error stage of its own) ends in the error stage, not in reading', async () => {
  picker(async () => [{ uri: 'file:///a.xml', name: 'a.xml' }]);
  mockImport.mockImplementation(async (_db, _files, onProgress) => { onProgress({ stage: 'reading', file: 1, files: 1 }); throw new Error('db'); });
  const { result } = await renderHook(() => useImport(), { wrapper });
  await act(async () => { await result.current.pick(); });
  expect(result.current.progress).toMatchObject({ stage: 'error' });
});

test('picking again clears the last result: a cancelled picker returns to the steps', async () => {
  picker(async () => [{ uri: 'file:///a.xml', name: 'a.xml' }]);
  mockImport.mockImplementation(async (_db, _f, onProgress) => onProgress({ stage: 'done', summary: { files: [], accounts: [], newCount: 0, dupCount: 0 }, categorised: 0, toReview: 0, fixedFound: 0, skippedLlm: null }));
  const { result } = await renderHook(() => useImport(), { wrapper });
  await act(async () => { await result.current.pick(); });
  expect(result.current.progress?.stage).toBe('done');
  picker(async () => []);
  await act(async () => { await result.current.pick(); });
  expect(result.current.progress).toBeNull();
});
