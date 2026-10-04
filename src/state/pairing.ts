import { create } from 'zustand';

// The pairing in progress on this phone, shared by the invite, join and confirm screens. `code` is the six digits both
// phones show; `pendingId` is the joiner's member id on the inviter's side. Nothing secret lives here.
export interface Pairing { role: 'inviter' | 'joiner'; code: string; pendingId?: string; name?: string }

export const usePairing = create<{ current: Pairing | null; set: (p: Pairing | null) => void }>((set) => ({ current: null, set: (current) => set({ current }) }));
