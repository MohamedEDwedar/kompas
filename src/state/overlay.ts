import { create } from 'zustand';

export type SheetId = 'explain' | 'check' | 'wish' | 'cash' | 'income' | 'category' | 'category-pick' | 'accounts' | 'link-receipt' | 'item-edit' | 'candidate' | 'decide' | 'provision' | 'goal' | 'liability' | 'liability-add' | 'purchase' | 'purchase-edit' | 'purchase-assign' | 'contract' | 'quiet' | 'ai-test' | 'provider' | 'passphrase' | 'budget' | 'nibud' | 'receipt-store' | 'menu' | 'task' | 'store-rename' | 'store-merge' | 'store-split' | 'tx-filter' | 'new-list' | 'add-item' | 'pick-product' | 'list-settings' | 'list-item' | 'list-stores' | 'item-prices' | 'item-prices-differ' | 'plan' | 'share-import' | 'share-import-error' | 'share-types' | 'share-carrier' | 'share-send' | 'share-member' | 'share-create' | 'share-item' | 'share-split' | 'share-split-custom' | 'share-split-purchase' | 'share-settle' | 'share-settle-owe' | 'task-add';
export type DialogId = 'delete-receipt' | 'delete-income' | 'delete-fixed' | 'delete-contract' | 'delete-liability' | 'delete-purchase' | 'inactive' | 'restore' | 'history' | 'reset' | 'disconnect' | 'consent' | 'mail' | 'mail-disconnect' | 'chat-confirm' | 'list-delete' | 'share-leave' | 'share-remove' | 'share-stop';

export type ToastAction = { label: string; onPress: () => void };

export interface Overlay {
  sheet: { id: SheetId; props?: Record<string, unknown>; instant?: boolean } | null;
  dialog: { id: DialogId; props?: Record<string, unknown> } | null;
  toast: { text: string; action?: ToastAction } | null;
  openSheet(id: SheetId, props?: Record<string, unknown>, instant?: boolean): void;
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
    openSheet: (id, props, instant) => set({ sheet: { id, props, instant } }),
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

// Every prototype sheet id is "sh-" + this store's SheetId, verbatim (design/screens.json's `sheets[].id`,
// tools/design-sync's routes.json, and the `?sheet=` URL param app/_layout.tsx reads for the visual gate
// all go through this one place, per task-8-brief.md's "map in one place" instruction).
const SHEET_IDS: SheetId[] = ['explain', 'check', 'wish', 'cash', 'income', 'category', 'category-pick', 'accounts', 'link-receipt', 'item-edit', 'candidate', 'decide', 'provision', 'goal', 'liability', 'liability-add', 'purchase', 'purchase-edit', 'purchase-assign', 'contract', 'quiet', 'ai-test', 'provider', 'passphrase', 'budget', 'nibud', 'receipt-store', 'menu', 'task', 'store-rename', 'store-merge', 'store-split', 'tx-filter', 'new-list', 'add-item', 'pick-product', 'list-settings', 'list-item', 'list-stores', 'item-prices', 'item-prices-differ', 'plan', 'share-import', 'share-import-error', 'share-types', 'share-carrier', 'share-send', 'share-member', 'share-create', 'share-item', 'share-split', 'share-split-custom', 'share-split-purchase', 'share-settle', 'share-settle-owe', 'task-add'];

export function sheetIdFromPrototype(id: string): SheetId | null {
  const stripped = id.replace(/^sh-/, '');
  return (SHEET_IDS as string[]).includes(stripped) ? (stripped as SheetId) : null;
}
