import { act, renderHook } from '@testing-library/react-native';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useImport } from '../useImport';

const mockImport = jest.fn();
jest.mock('@/services/import/importStatements', () => ({ importStatementFiles: (...a: unknown[]) => mockImport(...a) }));
jest.mock('@/data/db', () => ({ getDb: () => ({}) }));
const mockPick = jest.fn();
jest.mock('@/platform/registry', () => ({ filePicker: () => ({ pickMany: mockPick }) }));
jest.mock('../queryKeys', () => ({ invalidate: async () => undefined }));

const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;

// Deep review C14: a rejected import ends in an error progress, and a second tap during a run is ignored.
test('C14: a rejection shows an error and a re-entrant pick is ignored', async () => {
  mockPick.mockResolvedValue([{ uri: 'a', name: 'a' }]);
  let release!: () => void;
  mockImport.mockImplementationOnce(() => new Promise<void>((_r, rej) => { release = () => rej(new Error('db')); }));
  const { result } = await renderHook(() => useImport(), { wrapper });
  let first!: Promise<void>;
  await act(async () => {
    first = result.current.pick();
    await new Promise((r) => setTimeout(r, 0));
    await result.current.pick(); // ignored: the first run is in flight
  });
  expect(mockImport).toHaveBeenCalledTimes(1);
  await act(async () => { release(); await first; });
  expect(result.current.progress).toMatchObject({ stage: 'error' });
});
