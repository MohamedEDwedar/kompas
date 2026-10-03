import type { ComponentType } from 'react';
import type { SheetId } from '@/state/overlay';
import { HeroExplain } from './HeroExplain';
import { Check } from './Check';
import { Wish } from './Wish';
import { Cash } from './Cash';
import { IncomeEdit } from './IncomeEdit';
import { Accounts } from './Accounts';
import { CategoryPicker, CategoryPick } from './CategoryPicker';
import { LinkReceipt } from './LinkReceipt';
import { ItemEdit } from './ItemEdit';
import { QuietHours } from './QuietHours';
import { ProviderPicker } from './ProviderPicker';
import { AiTest } from './AiTest';
import { CandidateEdit } from './CandidateEdit';
import { WishDecide } from './WishDecide';
import { ProvisionEdit } from './ProvisionEdit';
import { GoalEdit } from './GoalEdit';
import { LiabilityEdit } from './LiabilityEdit';
import { PurchaseAdd } from './PurchaseAdd';
import { PurchaseAssign } from './PurchaseAssign';
import { ContractEdit } from './ContractEdit';
import { Passphrase } from './Passphrase';
import { BudgetEdit } from './BudgetEdit';
import { NibudProfile } from './NibudProfile';
import { ReceiptStore } from './ReceiptStore';
import { Menu } from './Menu';
import { Task } from './Task';
import { StoreRename } from './StoreRename';
import { StoreMerge } from './StoreMerge';
import { StoreSplit } from './StoreSplit';
import { TxFilter } from './TxFilter';

// D1 content components land across several tasks of this stage (task 8: explain/check/wish/cash/
// accounts/income; task 9/10: category/link-receipt/item-edit; task-3 (D2): candidate/decide/provision/
// goal/liability/purchase/contract); this file is just the registry they plug into. An id still null
// lands in a later task.
export const SHEETS: Record<SheetId, ComponentType<any> | null> = {
  'explain': HeroExplain,
  'check': Check,
  'wish': Wish,
  'cash': Cash,
  'income': IncomeEdit,
  'category': CategoryPicker,
  'category-pick': CategoryPick,
  'accounts': Accounts,
  'link-receipt': LinkReceipt,
  'item-edit': ItemEdit,
  'candidate': CandidateEdit,
  'decide': WishDecide,
  'provision': ProvisionEdit,
  'goal': GoalEdit,
  'liability': LiabilityEdit,
  'purchase': PurchaseAdd,
  'purchase-assign': PurchaseAssign,
  'contract': ContractEdit,
  'quiet': QuietHours,
  'ai-test': AiTest,
  'provider': ProviderPicker,
  'passphrase': Passphrase,
  'budget': BudgetEdit,
  'nibud': NibudProfile,
  'receipt-store': ReceiptStore,
  // The side navigation's content; OverlayHost draws it in NavDrawer's start-edge frame, not the bottom Sheet.
  'menu': Menu,
  // Te doen (mail triage spec §5): one item's fields, Gedaan / Niet relevant / Open e-mail, or its "Klopt dit?".
  'task': Task,
  // Winkels (stores spec §3.3): a store's name, merging another store into it, splitting names off it.
  'store-rename': StoreRename,
  'store-merge': StoreMerge,
  'store-split': StoreSplit,
  // Transactions' filter chips (Period, Category, Account): one pick list.
  'tx-filter': TxFilter,
};
