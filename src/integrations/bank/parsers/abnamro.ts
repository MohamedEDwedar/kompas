import { aspspMatches } from '@/integrations/banks/registry';
import { rawName } from '@/normalise/merchant';
import { joinRemittance, type IDescriptionParser } from './types';

// ABN AMRO puts the counterparty in the text ("BEA, Betaalpas <merchant>,PAS…", "Naam: …", "IBAN: …"); the
// patterns live in normalise/merchant.ts, which the CAMT import already uses — one parser, two callers.
export const abnamro: IDescriptionParser = {
  id: 'abnamro',
  matches: (aspspName) => aspspMatches('abnamro', aspspName),
  parse: (i) => {
    const descriptionRaw = joinRemittance(i);
    const naam = /Naam:\s*(.+?)(?:\s{2,}|\s+(?:Machtiging|Omschrijving|Kenmerk|IBAN|Incassant|BIC):|$)/i.exec(descriptionRaw)?.[1]?.trim() ?? null;
    const iban = /IBAN:\s*([A-Z]{2}\d{2}[A-Z0-9]{10,30})/.exec(descriptionRaw)?.[1] ?? null;
    const counterpartyName = i.counterpartyName ?? naam;
    const counterpartyIban = i.counterpartyIban ?? iban;
    const hint = rawName({ counterpartyIban, counterpartyName: null, descriptionRaw, ownIbans: [] });
    return { counterpartyName, counterpartyIban, descriptionRaw, merchantHint: hint === 'atm' ? null : hint ?? counterpartyName };
  },
};
