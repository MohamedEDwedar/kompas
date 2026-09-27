import type { ReceiptSource } from './source';
import { photoSource } from './photo';
import { lidlSource } from './lidl';
import { ahSource } from './ah';
import { jumboSource } from './jumbo';
import { mailSource } from './mail';

// Phase 7 (phone spec §9): the receipt sources, in Settings → Bonnen order after Foto; Jumbo since Phase 9.
export const receiptSources: ReceiptSource[] = [photoSource, lidlSource, ahSource, jumboSource, mailSource];
export const sourceById = (id: string) => receiptSources.find((s) => s.id === id);
