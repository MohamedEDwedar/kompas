import { create } from 'zustand';
import type { AffordFrame } from '@/data/demo/afford';
import type { ExplainSheetProps } from '@/engine/explain';
import { CATEGORY_KEY } from '@/lib/categoryKeys';

export type SheetId = 'explain' | 'afford' | 'cash' | 'income' | 'category' | 'category-pick' | 'accounts' | 'link-receipt' | 'item-edit' | 'candidate' | 'decide' | 'goal' | 'liability' | 'purchase' | 'purchase-assign' | 'quiet' | 'ai-test' | 'provider' | 'passphrase' | 'budget' | 'receipt-store' | 'menu' | 'store-rename' | 'store-merge' | 'store-split' | 'tx-filter' | 'new-list' | 'add-item' | 'pick-product' | 'list-settings' | 'list-item' | 'list-stores' | 'item-prices' | 'item-prices-differ' | 'item-prices-estimated' | 'item-prices-alternative' | 'item-prices-answered' | 'plan' | 'share-import' | 'share-import-error' | 'share-types' | 'share-carrier' | 'share-send' | 'share-member' | 'share-create' | 'share-item' | 'share-split' | 'share-income' | 'share-split-custom' | 'share-split-purchase' | 'share-settle' | 'share-settle-owe' | 'liability-add' | 'purchase-edit' | 'plus' | 'plus-plan' | 'agenda-item' | 'agenda-detail' | 'period';
export type DialogId = 'delete-receipt' | 'delete-income' | 'delete-fixed' | 'inactive' | 'restore' | 'history' | 'reset' | 'disconnect' | 'consent' | 'mail' | 'mail-disconnect' | 'chat-confirm' | 'list-delete' | 'share-leave' | 'share-remove' | 'share-stop' | 'delete-liability' | 'delete-purchase' | 'agenda-delete';

export type ToastAction = { label: string; onPress: () => void };

/** What a sheet takes: typed where the sheet says so, so a wrong value does not compile. */
export type SheetProps<I extends SheetId> = I extends 'explain' ? ExplainSheetProps : Record<string, unknown>;

export interface Overlay {
  sheet: { id: SheetId; props?: Record<string, unknown>; instant?: boolean } | null;
  dialog: { id: DialogId; props?: Record<string, unknown> } | null;
  toast: { text: string; action?: ToastAction } | null;
  openSheet<I extends SheetId>(id: I, props?: SheetProps<I>, instant?: boolean): void;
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
    openSheet: (id, props, instant) => set({ sheet: { id, props: props as Record<string, unknown> | undefined, instant } }),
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
const SHEET_IDS: SheetId[] = ['explain', 'afford', 'cash', 'income', 'category', 'category-pick', 'accounts', 'link-receipt', 'item-edit', 'candidate', 'decide', 'goal', 'liability', 'purchase', 'purchase-assign', 'quiet', 'ai-test', 'provider', 'passphrase', 'budget', 'receipt-store', 'menu', 'store-rename', 'store-merge', 'store-split', 'tx-filter', 'new-list', 'add-item', 'pick-product', 'list-settings', 'list-item', 'list-stores', 'item-prices', 'item-prices-differ', 'item-prices-estimated', 'item-prices-alternative', 'item-prices-answered', 'plan', 'share-import', 'share-import-error', 'share-types', 'share-carrier', 'share-send', 'share-member', 'share-create', 'share-item', 'share-split', 'share-income', 'share-split-custom', 'share-split-purchase', 'share-settle', 'share-settle-owe', 'liability-add', 'purchase-edit', 'plus', 'plus-plan', 'agenda-item', 'agenda-detail', 'period'];

// A prototype frame that is a state of one sheet: the edit frame is the item sheet on the demo's Tandarts (item 2).
const AFFORD_FRAMES: Exclude<AffordFrame, 'wish' | 'saving'>[] = ['later', 'notyet', 'since', 'plan', 'both', 'bill', 'income', 'short', 'no', 'noplan', 'day', 'nobalance', 'statement', 'update', 'reconnect', 'nopayday', 'baddate', 'shared', 'shared-even', 'shared-own'];
const FRAME_STATES: Record<string, { id: SheetId; props: Record<string, unknown> }> = {
  ...Object.fromEntries(AFFORD_FRAMES.map((frame) => [`afford-${frame}`, { id: 'afford' as const, props: { frame } }])),
  'decide-saving': { id: 'decide', props: { saving: true } },
  // As "Change" on the demo's candidate opens it (Netflix, a subscription): a pick goes back there.
  'category-pick': { id: 'category-pick', props: { selectedKey: CATEGORY_KEY.subscriptions, onSelect: () => useOverlay.getState().openSheet('candidate', undefined, true) } },
  'agenda-item-edit': { id: 'agenda-item', props: { id: 2 } },
  // The income sheet on a yearly income whose month nobody knows (Clarity C6).
  'income-nomonth': { id: 'income', props: { edit: { id: 2, label: 'Holiday allowance', amountCents: 196000, cadence: 'yearly', dayOfMonth: null, month: null, isPrimary: false } } },
  'explain-money': { id: 'explain', props: { kind: 'kept' } },
  'explain-due': { id: 'explain', props: { kind: 'due' } },
  'explain-outstanding': { id: 'explain', props: { kind: 'outstanding' } },
  'explain-health': { id: 'explain', props: { kind: 'health' } },
};

export function sheetIdFromPrototype(id: string): SheetId | null {
  const stripped = id.replace(/^sh-/, '');
  if (Object.hasOwn(FRAME_STATES, stripped)) return FRAME_STATES[stripped].id;
  return (SHEET_IDS as string[]).includes(stripped) ? (stripped as SheetId) : null;
}

/** The props the frame's state needs (`?sheet=sh-agenda-item-edit`), none for a plain sheet. */
export function sheetPropsFromPrototype(id: string): Record<string, unknown> | undefined {
  return FRAME_STATES[id.replace(/^sh-/, '')]?.props;
}
