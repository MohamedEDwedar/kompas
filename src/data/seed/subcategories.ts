// Build spec §26.1: the second level of the item taxonomy. `category` is a categories.key; `kind` keeps the
// older item-kind classes (leaks, the Groceries split) derivable from the subcategory.
export type ItemKind = 'staple' | 'fresh' | 'snack' | 'drink' | 'alcohol' | 'ready_meal' | 'household' | 'personal_care' | 'nonfood' | 'other';
export interface SubcategorySeed { category: string; name: string; kind: ItemKind; discretionary: boolean }

const G = (name: string, kind: ItemKind, discretionary = false): SubcategorySeed => ({ category: 'boodschappen', name, kind, discretionary });
const S = (category: string, name: string, discretionary = false): SubcategorySeed => ({ category, name, kind: 'other', discretionary });

export const SUBCATEGORIES: SubcategorySeed[] = [
  G('Fruit', 'fresh'), G('Groente', 'fresh'), G('Zuivel & eieren', 'staple'), G('Vlees & vis', 'fresh'), G('Brood', 'staple'),
  G('Voorraad', 'staple'), G('Diepvries', 'staple'), G('Snacks & zoet', 'snack', true), G('Frisdrank & koffie', 'drink', true),
  G('Alcohol', 'alcohol', true), G('Kant-en-klaar', 'ready_meal', true), G('Huishouden', 'household'), G('Verzorging', 'personal_care'),
  G('Baby & huisdier', 'nonfood'), G('Non-food', 'nonfood'), G('Statiegeld & korting', 'other'), G('Onbekend', 'other'),
  S('uiteten', 'Restaurant'), S('uiteten', 'Café'), S('uiteten', 'Fastfood', true), S('uiteten', 'Bezorging', true),
  S('vervoer', 'Brandstof'), S('vervoer', 'OV'), S('vervoer', 'Parkeren'), S('vervoer', 'Taxi', true),
];

export function itemKindOf(subcategoryName: string): ItemKind {
  return SUBCATEGORIES.find((s) => s.name === subcategoryName)?.kind ?? 'other';
}
