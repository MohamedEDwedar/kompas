// Settings → Import: each bank's download steps, in English (the dictionaries give Dutch and Arabic through tr()). The
// same table as the prototype's IMPORT_BANKS (prototype/parts/7-js.html); the banks are Bank connect's list. The file's
// format is read from its content (./index.ts), so the bank only chooses the steps shown.
import { banks } from '../banks/registry';
export { bankOfIban } from '../banks/registry';
export type ImportBankId = string;
export const IMPORT_SEND = 'Send the file to this phone, by e-mail or a cloud folder. A ZIP is fine.';
// The banks with a download page (config/banks.json order); a bank without importSteps has none.
export const IMPORT_BANKS: Record<ImportBankId, { name: string; steps: string[] }> = Object.fromEntries(
  banks().filter((b) => b.importSteps.length > 0).map((b) => [b.id, { name: b.name, steps: b.importSteps }]),
);
export const isImportBank = (id: string): id is ImportBankId => id in IMPORT_BANKS;
