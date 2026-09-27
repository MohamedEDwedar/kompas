export interface ParsedDescription { counterpartyName: string | null; counterpartyIban: string | null; descriptionRaw: string; merchantHint: string | null }
export interface ParserInput { remittance: string[]; counterpartyName: string | null; counterpartyIban: string | null; bankCode: string | null }
export interface IDescriptionParser { id: string; matches(aspspName: string): boolean; parse(i: ParserInput): ParsedDescription }

// One line like CAMT's <Ustrd> parts, so an Enable Banking row and its CAMT twin describe themselves alike.
export const joinRemittance = (i: ParserInput) => (i.remittance.length ? i.remittance : i.bankCode ? [i.bankCode] : []).map((s) => s.trim()).filter(Boolean).join(' ');
