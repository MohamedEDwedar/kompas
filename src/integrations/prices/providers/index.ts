import type { PriceSource } from '../types';
import { source as ah } from './ah';
import { source as lidl } from './lidl';
import { source as checkjebon } from './checkjebon';

// AGENTS.md §6: the one list of price adapters. config/prices.json orders and enables them.
export const adapters: PriceSource[] = [ah, lidl, checkjebon];
