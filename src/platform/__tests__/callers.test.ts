import { renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { __setPlatformForTests } from '../registry';
import { useSession } from '@/state/session';

const mockCaps = { camera: false, backup: false };
jest.mock('../capabilities', () => ({ capabilities: mockCaps }));
const mockListBackups = jest.fn(async () => []);
jest.mock('@/integrations/backup/BackupService', () => ({ listBackups: (...a: unknown[]) => mockListBackups(...(a as [])) }));
jest.mock('@/data/db', () => ({ getDb: () => ({}) }));

afterEach(() => __setPlatformForTests());

test('useScan mounts no camera when capabilities.camera is false', async () => {
  const request = jest.fn();
  __setPlatformForTests({ cameraAccess: { usePermission: () => ({ granted: false, canAsk: true, status: 'undetermined' as const, request }), Camera: () => null } });
  useSession.setState({ demo: false });
  const { useScan } = require('@/hooks/useScan');
  expect((await renderHook(() => useScan())).result.current.mountCamera).toBe(false);
  expect(request).not.toHaveBeenCalled();
});

test('useBackupList is disabled when capabilities.backup is false', async () => {
  useSession.setState({ demo: false });
  const { useBackupList } = require('@/hooks/useBackup');
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: new QueryClient() }, children);
  await renderHook(() => useBackupList(), { wrapper });
  expect(mockListBackups).not.toHaveBeenCalled();
});

test('openBankApp opens abnamro:// through urlOpener and falls back to the Play Store when it rejects', async () => {
  const open = jest.fn(async (u: string) => { if (u === 'abnamro://') throw new Error('no handler'); });
  __setPlatformForTests({ urlOpener: { open, canOpen: async () => true } });
  const { openBankApp } = require('@/integrations/banks/launcher');
  await openBankApp();
  expect(open.mock.calls.map((c) => c[0])).toEqual(['abnamro://', 'https://play.google.com/store/apps/details?id=com.abnamro.nl.mobile.payments']);
});
