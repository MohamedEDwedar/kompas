import type { ComponentType } from 'react';
import type { SheetId } from '@/state/overlay';

// D1 content components land across several tasks of this stage (task 8: explain/check/wish/cash/
// accounts/income; task 9/10: category/link-receipt/item-edit; task-3 (D2): candidate/decide/
// goal/liability/purchase); this file is just the registry they plug into. An id still null
// lands in a later task.
// Each sheet's code is required when it first opens (Performance B: nothing heavy before first paint).
export const SHEETS: Record<SheetId, (() => ComponentType<any>) | null> = {
  'explain': () => require('./Explain').Explain,
  // The Money period picker's choices.
  'period': () => require('./Period').Period,
  'check': () => require('./Check').Check,
  'cash': () => require('./Cash').Cash,
  'income': () => require('./IncomeEdit').IncomeEdit,
  'category': () => require('./CategoryPicker').CategoryPicker,
  'category-pick': () => require('./CategoryPicker').CategoryPick,
  'accounts': () => require('./Accounts').Accounts,
  'link-receipt': () => require('./LinkReceipt').LinkReceipt,
  'item-edit': () => require('./ItemEdit').ItemEdit,
  'candidate': () => require('./CandidateEdit').CandidateEdit,
  'decide': () => require('./WishDecide').WishDecide,
  'goal': () => require('./GoalEdit').GoalEdit,
  'liability': () => require('./LiabilityEdit').LiabilityEdit,
  'liability-add': () => require('./LiabilityAdd').LiabilityAdd,
  'purchase': () => require('./PurchaseAdd').PurchaseAdd,
  'purchase-edit': () => require('./PurchaseEdit').PurchaseEdit,
  'purchase-assign': () => require('./PurchaseAssign').PurchaseAssign,
  'quiet': () => require('./QuietHours').QuietHours,
  'ai-test': () => require('./AiTest').AiTest,
  'provider': () => require('./ProviderPicker').ProviderPicker,
  'passphrase': () => require('./Passphrase').Passphrase,
  'budget': () => require('./BudgetEdit').BudgetEdit,
  'receipt-store': () => require('./ReceiptStore').ReceiptStore,
  // The side navigation's content; OverlayHost draws it in NavDrawer's start-edge frame, not the bottom Sheet.
  'menu': () => require('./Menu').Menu,
  // Winkels (stores spec §3.3): a store's name, merging another store into it, splitting names off it.
  'store-rename': () => require('./StoreRename').StoreRename,
  'store-merge': () => require('./StoreMerge').StoreMerge,
  'store-split': () => require('./StoreSplit').StoreSplit,
  // Transactions' filter chips (Period, Category, Account): one pick list.
  'tx-filter': () => require('./TxFilter').TxFilter,
  // Shopping list: a new list (name, repeats, the stores to compare in).
  'new-list': () => require('./NewList').NewList,
  // Shopping list's page: add an item (smart search), which product a typed word means, the list's settings, one item, the list's stores.
  'add-item': () => require('./AddItem').AddItem,
  'pick-product': () => require('./PickProduct').PickProduct,
  'list-settings': () => require('./ListSettings').ListSettings,
  'list-item': () => require('./ListItem').ListItem,
  'list-stores': () => require('./ListStores').ListStores,
  // Check prices: every quote of one item (and the frame where its sources disagree), and the three plans.
  'item-prices': () => require('./ItemPrices').ItemPrices,
  'item-prices-differ': () => require('./ItemPrices').ItemPricesDiffer,
  'plan': () => require('./PlanChooser').PlanChooser,
  // Sharing: an opened .kompas file (what it holds, Apply) and a file that cannot be opened.
  'share-import': () => require('./ShareImport').ShareImport,
  'share-import-error': () => require('./ShareImport').ShareImportError,
  // Sharing: what to share, how changes travel, the file to send, one member, a new household, one shared item.
  'share-types': () => require('./ShareTypes').ShareTypes,
  'share-carrier': () => require('./ShareCarrier').ShareCarrier,
  'share-send': () => require('./ShareSend').ShareSend,
  'share-member': () => require('./ShareMember').ShareMember,
  'share-create': () => require('./ShareCreate').ShareCreate,
  // Clarity C8: the ways to become a household, from the setup page and Plan → Shared.
  'share-pair': () => require('./SharePair').SharePair,
  // The split a category starts with (Settings → Household → Default share).
  'share-default': () => require('./ShareDefault').ShareDefault,
  'share-item': () => require('./ShareItem').ShareItem,
  // Household sharing S2: how one shared cost is split (50 / 50, by income, custom) and my own income for splitting.
  'share-split': () => require('./ShareSplit').ShareSplit,
  'share-income': () => require('./ShareIncome').ShareIncome,
  'share-split-custom': () => require('./ShareSplit').ShareSplitCustom,
  'share-split-purchase': () => require('./ShareSplit').ShareSplitPurchase,
  // Settle up: the member who received the money records it; the one who owes sees what to transfer.
  'share-settle': () => require('./ShareSettle').ShareSettle,
  'share-settle-owe': () => require('./ShareSettle').ShareSettleOwe,
  // To do with the household on: a to-do the owner types (the only kind that is shared).
  // The + button (Clarity C3): the six things to add, and the second step of "Fixed cost or income".
  'plus': () => require('./Plus').Plus,
  'plus-plan': () => require('./Plus').PlusPlan,
  // The Agenda (Clarity C4): one item (a new or edited appointment or reminder) and its detail.
  'agenda-item': () => require('./AgendaItem').AgendaItem,
  'agenda-detail': () => require('./AgendaDetail').AgendaDetail,
};
