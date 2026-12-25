import type { Db } from '../db';
import type { Pot, PotBill } from '@/engine/joint';

export interface JointPot { pot: Pot; balance: { day: string; cents: number } | null; bills: PotBill[]; names: Record<string, string>; salary: boolean }
export const loadJoint = async (_db: Db, _now: Date): Promise<JointPot | null> => null; // not built yet
