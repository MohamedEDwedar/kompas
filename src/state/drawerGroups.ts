import { create } from 'zustand';
import type { FeatureGroup } from '@/navigation/features';

// The demo's open drawer groups: in memory for the session only, never written to the demo database (like every
// other demo-mode choice, which toasts instead of saving). null: not chosen yet → GROUP_DEFAULT_OPEN.
export const useDemoDrawerGroups = create<{ open: FeatureGroup[] | null }>(() => ({ open: null }));
