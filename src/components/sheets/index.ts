import type { ComponentType } from 'react';
import type { SheetId } from '@/state/overlay';
import { HeroExplain } from './HeroExplain';
import { Check } from './Check';
import { Wish } from './Wish';
import { Cash } from './Cash';
import { IncomeEdit } from './IncomeEdit';
import { Accounts } from './Accounts';
import { CategoryPicker } from './CategoryPicker';
import { LinkReceipt } from './LinkReceipt';
import { ItemEdit } from './ItemEdit';
import { QuietHours } from './QuietHours';
import { ProviderPicker } from './ProviderPicker';
import { AiTest } from './AiTest';

// D1 content components land across several tasks of this stage (task 8: explain/check/wish/cash/
// accounts/income; task 9/10: category/link-receipt/item-edit); this file is just the registry
// they plug into. An id still null lands in a later task.
export const SHEETS: Record<SheetId, ComponentType<any> | null> = {
  'explain': HeroExplain,
  'check': Check,
  'wish': Wish,
  'cash': Cash,
  'income': IncomeEdit,
  'category': CategoryPicker,
  'accounts': Accounts,
  'link-receipt': LinkReceipt,
  'item-edit': ItemEdit,
  'candidate': null,
  'decide': null,
  'provision': null,
  'goal': null,
  'liability': null,
  'purchase': null,
  'contract': null,
  'quiet': QuietHours,
  'ai-test': AiTest,
  'provider': ProviderPicker,
};
