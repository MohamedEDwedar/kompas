import { asc } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { paymentLabel } from '@/data/repos/purchases';
import { transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { bankTransactionToRow } from '@/integrations/bank/mapTransaction';
import type { BankTransaction } from '@/integrations/bank/types';
import { postProcessNew } from '@/services/sync/postProcess';
import { importStatementFiles } from '../importStatements';

jest.mock('expo-file-system', () => ({ File: jest.fn() }));
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => null }));
jest.mock('@/integrations/backup/BackupService', () => ({ maybeBackup: async () => 'skipped' }));

// Clarity C8, E-6: what the partner reads of a shared payment, for every way a bank row gets into the app. In each: a shop paid by card, a transfer to a
// person and a payment request of a person. Synthetic rows in each bank's layout; example IBANs, made-up names.
const offline = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
const PERSON = 'NL91ABNA0417164300', TIKKIE = 'NL13ABNA0506417344';
const q = (...cells: string[]) => cells.map((c) => `"${c}"`).join(',');

const FILES: Record<string, string> = {
  'ING, CSV': [
    q('Datum', 'Naam / Omschrijving', 'Rekening', 'Tegenrekening', 'Code', 'Af Bij', 'Bedrag (EUR)', 'Mutatiesoort', 'Mededelingen'),
    q('20260501', 'Albert Heijn 1234', 'NL69INGB0123456789', '', 'BA', 'Af', '23,45', 'Betaalautomaat', 'Pasvolgnr: 001 01-05-2026 14:10 Transactie: 12A3B4 Term: AB123C'),
    q('20260502', 'J. Example', 'NL69INGB0123456789', PERSON, 'GT', 'Af', '60,00', 'Online bankieren', `Naam: J. Example Omschrijving: Eten IBAN: ${PERSON}`),
    q('20260503', 'J. Example via Tikkie', 'NL69INGB0123456789', TIKKIE, 'ID', 'Af', '15,00', 'iDEAL', `Naam: J. Example via Tikkie Omschrijving: Eten IBAN: ${TIKKIE}`),
  ].join('\n'),
  'Rabobank, CSV': [
    q('IBAN/BBAN', 'Munt', 'BIC', 'Volgnr', 'Datum', 'Rentedatum', 'Bedrag', 'Saldo na trn', 'Tegenrekening IBAN/BBAN', 'Naam tegenpartij', 'Naam uiteindelijke partij', 'Naam initiërende partij', 'BIC tegenpartij', 'Code', 'Batch ID', 'Transactiereferentie', 'Machtigingskenmerk', 'Incassant ID', 'Betalingskenmerk', 'Omschrijving-1', 'Omschrijving-2', 'Omschrijving-3', 'Reden retour', 'Oorspr bedrag', 'Oorspr munt', 'Koers'),
    ...([['1', '2026-05-01', '-23,45', '', 'Albert Heijn 1234', 'bc', 'Betaalautomaat 14:10 pasnr. 001'], ['2', '2026-05-02', '-60,00', PERSON, 'J. Example', 'cb', 'Eten'], ['3', '2026-05-03', '-15,00', TIKKIE, 'J. Example via Tikkie', 'id', '001254342961 Eten']] as const)
      .map(([nr, day, amount, iban, name, code, text]) => q('NL44RABO0123456789', 'EUR', 'RABONL2U', nr, day, day, amount, '+100,00', iban, name, '', '', '', code, '', '', '', '', '', text, '', '', '', '', '', '')),
  ].join('\n'),
  'bunq, CSV': [
    q('Date', 'Interest Date', 'Amount', 'Account', 'Counterparty', 'Name', 'Description'),
    q('2026-05-01', '2026-05-01', '-23.45', 'NL23BUNQ0123456789', '', 'Albert Heijn', 'Card payment; Albert Heijn 1234 Veghel'),
    q('2026-05-02', '2026-05-02', '-60.00', 'NL23BUNQ0123456789', PERSON, 'J. Example', 'Eten'),
    q('2026-05-03', '2026-05-03', '-15.00', 'NL23BUNQ0123456789', TIKKIE, 'J. Example via Tikkie', '001254342961 Eten'),
  ].join('\n'),
  'Revolut, CSV': [
    'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance',
    'CARD_PAYMENT,Current,2026-05-01 09:00:00,2026-05-01 09:00:05,Albert Heijn,-23.45,0.00,EUR,COMPLETED,176.55',
    'TRANSFER,Current,2026-05-02 09:00:00,2026-05-02 09:00:05,To J Example,-60.00,0.00,EUR,COMPLETED,116.55',
    'TRANSFER,Current,2026-05-03 09:00:00,2026-05-03 09:00:05,J Example via Tikkie,-15.00,0.00,EUR,COMPLETED,101.55',
  ].join('\n'),
  'Triodos, CSV': [
    q('01-05-2026', 'NL70TRIO0123456789', '23,45', 'Debet', 'Albert Heijn 1234', '', 'BA', 'Betaalautomaat 14:10 pasnr. 001', '176,55'),
    q('02-05-2026', 'NL70TRIO0123456789', '60,00', 'Debet', 'J. Example', PERSON, 'OV', 'Eten', '116,55'),
    q('03-05-2026', 'NL70TRIO0123456789', '15,00', 'Debet', 'J. Example via Tikkie', TIKKIE, 'ID', '001254342961 Eten', '101,55'),
  ].join('\n'),
  'ASN Bank, CSV': [
    `01-05-2026,NL57ASNB0123456789,,,,,,EUR,200.00,EUR,-23.45,01-05-2026,01-05-2026,8888,BEA,1,,'Albert Heijn 1234>VEGHEL 01.05.26 14:10',1`,
    `02-05-2026,NL57ASNB0123456789,${PERSON},J. Example,,,,EUR,176.55,EUR,-60.00,02-05-2026,02-05-2026,8840,OVB,2,,'Eten',1`,
    `03-05-2026,NL57ASNB0123456789,${TIKKIE},J. Example via Tikkie,,,,EUR,116.55,EUR,-15.00,03-05-2026,03-05-2026,8810,IDB,3,,'001254342961 Eten',1`,
  ].join('\n'),
  'ABN AMRO, MT940': [
    'ABNANL2A', '940', 'ABNANL2A', ':20:ABN AMRO BANK NV', ':25:NL02ABNA0123456789', ':28:00000/01', ':60F:C260501EUR200,00',
    ':61:2605010501D23,45N426NONREF', ':86:BEA, Betaalpas ALBERT HEIJN 1234 VEGHEL,PAS123 NR:8H2K3L, 01.05.26/14:31',
    ':61:2605020502D60,00N658NONREF', `:86:/TRTP/SEPA OVERBOEKING/IBAN/${PERSON}/BIC/ABNANL2A/NAME/J. Example/REMI/Eten`,
    ':61:2605030503D15,00N658NONREF', `:86:/TRTP/iDEAL/WERO/IBAN/${TIKKIE}/BIC/ABNANL2A/NAME/J. Example via Tikkie/REMI/001254342961 Eten`,
    ':62F:C260503EUR101,55', '-', '',
  ].join('\r\n'),
  'CAMT.053': `<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><GrpHdr><MsgId>1</MsgId></GrpHdr><Stmt><Id>1</Id><Acct><Id><IBAN>NL02ABNA0123456789</IBAN></Id><Ccy>EUR</Ccy></Acct>${
    ([['2026-05-01', '23.45', '', 'BEA, Betaalpas   ALBERT HEIJN 1234 VEGHEL,PAS123   NR:8H2K3L, 01.05.26/14:31   VEGHEL'], ['2026-05-02', '60.00', `<Cdtr><Nm>J. Example</Nm></Cdtr><CdtrAcct><Id><IBAN>${PERSON}</IBAN></Id></CdtrAcct>`, 'Eten'], ['2026-05-03', '15.00', `<Cdtr><Nm>J. Example via Tikkie</Nm></Cdtr><CdtrAcct><Id><IBAN>${TIKKIE}</IBAN></Id></CdtrAcct>`, '001254342961 Eten']] as const)
      .map(([day, amount, parties, text], i) => `<Ntry><Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>${day}</Dt></BookgDt><AcctSvcrRef>R${i}</AcctSvcrRef><NtryDtls><TxDtls>${parties && `<RltdPties>${parties}</RltdPties>`}<RmtInf><Ustrd>${text}</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`).join('')
  }</Stmt></BkToCstmrStmt></Document>`,
};

type Db = ReturnType<typeof makeTestDb>['db'];
const labels = async (db: Db): Promise<string[]> => {
  const rows = await db.select({ id: transactions.id }).from(transactions).orderBy(asc(transactions.bookingDate));
  return Promise.all(rows.map((r) => paymentLabel(db, r.id)));
};
const SHOP = expect.stringMatching(/albert heijn/i);

test.each(Object.keys(FILES))('%s: the shop has its name, a person is "Payment", by transfer and by payment request', async (format) => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await importStatementFiles(db, ['export'], () => {}, { read: async () => FILES[format], fetchImpl: offline });
  expect(await labels(db)).toEqual([SHOP, 'Payment', 'Payment']);
});

const synced = (o: Partial<BankTransaction> & { bookingDate: string }): BankTransaction => ({ reference: null, amountCents: -1500, currency: 'EUR', booked: true, valueDate: null, counterpartyName: null, counterpartyIban: null, remittance: [], bankCode: null, ...o });
test.each<[string, string, BankTransaction[], unknown[]]>([
  ['ABN AMRO, synced', 'ABN AMRO', [
    synced({ bookingDate: '2026-05-01', remittance: ['BEA, Betaalpas', 'ALBERT HEIJN 1234 VEGHEL,PAS123', 'NR:8H2K3L, 01.05.26/14:31', 'VEGHEL'] }),
    synced({ bookingDate: '2026-05-02', remittance: ['SEPA Overboeking', `IBAN: ${PERSON}`, 'Naam: J. Example', 'Omschrijving: Eten'] }),
    synced({ bookingDate: '2026-05-03', remittance: ['SEPA iDEAL', `IBAN: ${TIKKIE}`, 'Naam: J. Example via Tikkie', 'Omschrijving: Eten'] }),
  ], [SHOP, 'Payment', 'Payment']],
  // Any other bank: nothing says how it was paid, so a shop is "Payment" too until a receipt, a legal form or the classifier names it.
  ['another bank, synced', 'Bank', [
    synced({ bookingDate: '2026-05-01', counterpartyName: 'Albert Heijn 1234', remittance: ['14:10 1234'] }),
    synced({ bookingDate: '2026-05-02', counterpartyName: 'J. Example', counterpartyIban: PERSON, remittance: ['Eten'] }),
    synced({ bookingDate: '2026-05-03', counterpartyName: 'J. Example via Tikkie', remittance: ['Eten'] }),
    synced({ bookingDate: '2026-05-04', counterpartyName: 'Ziggo Services B.V.', counterpartyIban: 'NL39RABO0300065264', remittance: ['Factuur'] }),
  ], ['Payment', 'Payment', 'Payment', 'Ziggo Services B.V.']],
])('%s', async (_what, aspspName, items, expected) => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const id = await upsertAccount(db, { iban: 'NL02ABNA0123456789', provider: 'camt', currency: 'EUR' });
  const now = new Date('2026-05-05T10:00:00Z');
  const { inserted } = await insertTransactions(db, items.map((t) => bankTransactionToRow(t, { id, iban: 'NL02ABNA0123456789', aspspName }, 'aggregator', now)!));
  await postProcessNew(db, inserted, { fetchImpl: offline });
  expect(await labels(db)).toEqual(expected);
});
