import { ABN_AMRO_APP, ABN_AMRO_STORE, openBankApp } from '../bankApp';

// DECISIONS #11: the payday banner opens the ABN AMRO app, or its Play Store page when it is not installed.
test('opens the app; falls back to the store when the scheme has no handler', async () => {
  const opened: string[] = [];
  await openBankApp(async (u) => { opened.push(u); });
  expect(opened).toEqual([ABN_AMRO_APP]);
  opened.length = 0;
  await openBankApp(async (u) => { opened.push(u); if (u === ABN_AMRO_APP) throw new Error('no handler'); });
  expect(opened).toEqual([ABN_AMRO_APP, ABN_AMRO_STORE]);
});
