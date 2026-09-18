import type { ComponentType } from 'react';
import type { SheetId } from '@/state/overlay';

// D1 content components land in later tasks of this stage (task 8: explain/check/wish/cash/
// accounts/income, task 9/10: category/link-receipt/item-edit); this file is just the registry
// they plug into. Every id starts null; a later task swaps its entry for the real component.
export const SHEETS: Record<SheetId, ComponentType<any> | null> = {
  'explain': null,
  'check': null,
  'wish': null,
  'cash': null,
  'income': null,
  'category': null,
  'accounts': null,
  'link-receipt': null,
  'item-edit': null,
  'candidate': null,
  'decide': null,
  'provision': null,
  'goal': null,
  'liability': null,
  'purchase': null,
  'contract': null,
  'quiet': null,
  'ai-test': null,
  'provider': null,
};
