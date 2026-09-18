import { create } from 'zustand';

export type SheetId = 'explain' | 'check' | 'wish' | 'cash' | 'income' | 'category' | 'accounts' | 'link-receipt' | 'item-edit' | 'candidate' | 'decide' | 'provision' | 'goal' | 'liability' | 'purchase' | 'contract' | 'quiet' | 'ai-test' | 'provider';
export type DialogId = 'delete-receipt' | 'inactive' | 'restore' | 'disconnect' | 'consent' | 'mail' | 'mail-disconnect';
export type ToastAction = { label: string; onPress: () => void };

export interface Overlay {
  sheet: { id: SheetId; props?: Record<string, unknown> } | null;
  dialog: { id: DialogId; props?: Record<string, unknown> } | null;
  toast: { text: string; action?: ToastAction } | null;
  openSheet(id: SheetId, props?: Record<string, unknown>): void;
  closeSheet(): void;
  openDialog(id: DialogId, props?: Record<string, unknown>): void;
  closeDialog(): void;
  showToast(text: string, action?: ToastAction): void;
  hideToast(): void;
}

export const useOverlay = create<Overlay>((set) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    sheet: null,
    dialog: null,
    toast: null,
    openSheet: (id, props) => set({ sheet: { id, props } }),
    closeSheet: () => set({ sheet: null }),
    openDialog: (id, props) => set({ dialog: { id, props } }),
    closeDialog: () => set({ dialog: null }),
    showToast: (text, action) => {
      clearTimeout(timer);
      set({ toast: { text, action } });
      timer = setTimeout(() => set({ toast: null }), 2500);
    },
    hideToast: () => { clearTimeout(timer); set({ toast: null }); },
  };
});
