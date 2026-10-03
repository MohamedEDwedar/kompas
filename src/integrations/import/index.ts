import { parseCamt, type ParsedStatement } from '@/integrations/camt/parser';
import { parseMt940 } from './mt940';
import { parseCsv, sniffCsv } from './csv';

// Statement files (Settings → Import): the format is read from the content, never from the file name.
// Bank-specific statement knowledge lives only in these importers.
export interface IStatementImporter { id: 'camt053' | 'mt940' | 'csv'; sniff(head: string): boolean; parse(content: string): ParsedStatement[] }

export const statementImporters: IStatementImporter[] = [
  { id: 'camt053', sniff: (head) => /camt\.053/i.test(head) || /<BkToCstmrStmt/i.test(head), parse: parseCamt },
  { id: 'mt940', sniff: (head) => /(^|\n):20:/.test(head.replace(/\r/g, '')), parse: parseMt940 },
  // ING, Rabobank, bunq, Revolut, Triodos and ASN Bank CSV exports, known by their header row or first row's shape.
  { id: 'csv', sniff: sniffCsv, parse: parseCsv },
];

export function importerFor(content: string, forced?: IStatementImporter['id']): IStatementImporter | null {
  if (forced) return statementImporters.find((i) => i.id === forced) ?? null;
  const head = content.slice(0, 4096);
  return statementImporters.find((i) => i.sniff(head)) ?? null;
}
