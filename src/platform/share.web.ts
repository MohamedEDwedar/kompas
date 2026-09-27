// The web build is not a share target (Phase 6b Task 3 is Android).
export function useIncomingText(): { text: string | null; clear: () => void } {
  return { text: null, clear: () => {} };
}
