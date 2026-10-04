import { urlOpener } from '@/platform/registry';

// DECISIONS #11: the payday banner and notification open the ABN AMRO app (abnamro://), or its Play Store page
// when it is not installed (openURL rejects a scheme nothing handles).
export const ABN_AMRO_APP = 'abnamro://';
export const ABN_AMRO_STORE = 'https://play.google.com/store/apps/details?id=com.abnamro.nl.mobile.payments';

export async function openBankApp(open: (url: string) => Promise<unknown> = (u) => urlOpener().open(u)): Promise<void> {
  try {
    await open(ABN_AMRO_APP);
  } catch {
    await open(ABN_AMRO_STORE);
  }
}
