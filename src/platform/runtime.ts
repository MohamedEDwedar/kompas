import { Platform } from 'react-native';

// The only reader of Platform.OS in the new platform code (AGENTS.md §6: the OS is a provider choice).
const os = Platform.OS === 'ios' || Platform.OS === 'web' ? Platform.OS : 'android';
export const runtime: { os: 'android' | 'ios' | 'web'; isWeb: boolean } = { os, isWeb: os === 'web' };
