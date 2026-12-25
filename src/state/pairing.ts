import { create } from 'zustand';

// The pairing in progress on this phone, shared by the invite, join and confirm screens. `code` is the six digits both
// phones show; `pendingId` is the joiner's member id on the inviter's side.
export interface Pairing { role: 'inviter' | 'joiner'; code: string; pendingId?: string; name?: string }

interface PairingState {
  current: Pairing | null;
  set: (p: Pairing | null) => void;
  /** An invite that was opened from outside (a link, a file) and waits for the owner's Join on the join page. A key to a household: in memory only, never in an address or a log. */
  invite: string | null;
  open: (payload: string) => void;
  forget: () => void;
}

export const usePairing = create<PairingState>((set) => ({
  current: null,
  set: (current) => set({ current }),
  invite: null,
  open: (invite) => set({ invite }),
  forget: () => set({ invite: null }),
}));
