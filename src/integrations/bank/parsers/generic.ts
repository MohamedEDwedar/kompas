import { joinRemittance, type IDescriptionParser } from './types';

// Any bank: the structured counterparty fields, and the first remittance line as the merchant otherwise.
export const generic: IDescriptionParser = {
  id: 'generic',
  matches: () => true,
  parse: (i) => ({ counterpartyName: i.counterpartyName, counterpartyIban: i.counterpartyIban, descriptionRaw: joinRemittance(i), merchantHint: i.counterpartyName ?? i.remittance[0]?.trim() ?? null }),
};
