import type { MoneyFigures, MoneyPart } from '../repos/money';
import { CATEGORY_KEY } from '@/lib/categoryKeys';

// Money's demo figures, those of the prototype's frames (money, sh-explain-money): In 3.300,00, Out 2.472,70, Kept 827,30.
export const demoFigures: MoneyFigures = { inCents: 330000, outFixedCents: 183000, outVariableCents: 64270, outCents: 247270, keptCents: 82730, savedCents: 25000 };

const part = (key: string, label: string, fixed: boolean, cents: number): MoneyPart => ({ key, label, fixed, cents });
/** Biggest first, as the reader gives them. `label` is the stored category name. */
export const demoParts: MoneyPart[] = [
  part(CATEGORY_KEY.housing, 'Wonen', true, 143667),
  part(CATEGORY_KEY.groceries, 'Boodschappen', false, 31200),
  part(CATEGORY_KEY.insurance, 'Verzekeringen', true, 25334),
  part(CATEGORY_KEY.subscriptions, 'Abonnementen', true, 13999),
  part(CATEGORY_KEY.clothing, 'Kleding', false, 9600),
  part(CATEGORY_KEY.eatingOut, 'Uit eten', false, 9600),
  part(CATEGORY_KEY.delivery, 'Bezorgd', false, 4400),
  part(CATEGORY_KEY.transport, 'Vervoer', false, 4100),
  part(CATEGORY_KEY.coffee, 'Koffie & snacks', false, 3100),
  part(CATEGORY_KEY.other, 'Overig', false, 2270),
];
