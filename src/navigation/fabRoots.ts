import { usePathname } from 'expo-router';

// The four area roots that carry the + button (Clarity C3). One list: PlusFab shows on them, Toast rides above the button on
// them (prototype 1-head.html `#phone[data-fab="1"] .toast`) and TabScreen pads its scroll clear of it (`... .screen .scroll`).
export const FAB_ROOTS: readonly string[] = ['/', '/money', '/plan', '/agenda'];

export function useIsFabRoot(): boolean {
  return FAB_ROOTS.includes(usePathname());
}
