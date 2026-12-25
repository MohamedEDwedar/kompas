import type { AffordReady, AffordResult } from '@/engine/afford';
import type { Lang } from '@/state/session';

/** A sentence of the answer; `quiet`: how it was worked out, in ink-2 (UI spec 5.12). */
export interface AffordLine { text: string; quiet: boolean }
export interface AffordLineInput { lang: Lang; today: string; day: string; fellBack?: boolean; savingCents?: number; brief?: boolean }
export const affordLines = (_r: AffordResult, _o: AffordLineInput): AffordLine[] => [];
export const wishStatus = (_w: { amountCents: number; yourCents: number | null; goalId: number | null }, _v: AffordReady, _lang: Lang): { text: string; tone: 'fine' | 'tight' | 'ink-2' } | null => null;
