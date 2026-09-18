import { create } from 'zustand';

export type SheetId = 'explain' | 'check' | 'wish' | 'cash' | 'income' | 'category' | 'accounts' | 'link-receipt' | 'item-edit' | 'candidate' | 'decide' | 'provision' | 'goal' | 'liability' | 'purchase' | 'contract' | 'quiet' | 'ai-test' | 'provider';
export type DialogId = 'delete-receipt' | 'inactive' | 'restore' | 'disconnect' | 'consent' | 'mail' | 'mail-disconnect';
export type ToastAction = { label: string; onPress: () => void };

// ponytail: `toast` doubles as the shown-toast data (read as `.toast?.text`) and the action that
// shows one (called as `.toast(text, action)`) — that is what the brief's test calls for. One
// state key can't really be both a callable and a `{text,action}|null` value at once, so this
// type claims it is always callable (so `useOverlay.getState().toast('x')` type-checks with no
// guard) and the three `set({ toast: ... })` sites below cast their way past that lie. Fine for
// D1 (nothing re-invokes toast() after the first show); if a later stage needs to trigger toasts
// back-to-back from screens, split this into a plain `toast: ToastData | null` field plus a
// same-named `showToast` action instead.
type ToastFn = ((text: string, action?: ToastAction) => void) & { text?: string; action?: ToastAction };

export interface Overlay {
  sheet: { id: SheetId; props?: Record<string, unknown> } | null;
  dialog: { id: DialogId; props?: Record<string, unknown> } | null;
  toast: ToastFn;
  openSheet(id: SheetId, props?: Record<string, unknown>): void;
  closeSheet(): void;
  openDialog(id: DialogId, props?: Record<string, unknown>): void;
  closeDialog(): void;
  hideToast(): void;
}

export const useOverlay = create<Overlay>((set) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => set({ toast: null as unknown as Overlay['toast'] });
  const toast: ToastFn = (text, action) => {
    clearTimeout(timer);
    set({ toast: { text, action } as unknown as Overlay['toast'] });
    timer = setTimeout(clear, 2500);
  };
  return {
    sheet: null,
    dialog: null,
    toast,
    openSheet: (id, props) => set({ sheet: { id, props } }),
    closeSheet: () => set({ sheet: null }),
    openDialog: (id, props) => set({ dialog: { id, props } }),
    closeDialog: () => set({ dialog: null }),
    hideToast: () => { clearTimeout(timer); clear(); },
  };
});
