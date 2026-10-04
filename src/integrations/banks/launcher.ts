import { urlOpener } from '@/platform/registry';
import type { UrlOpener } from '@/platform/types';
import { appOf, primaryBankId } from './registry';

// DECISIONS #11: the payday banner and notification open the bank's app, or its Play Store page when it is not
// installed (openURL rejects a scheme nothing handles).
export async function openBankApp(bankId: string | null = primaryBankId(), o: { opener?: UrlOpener } = {}): Promise<void> {
  const app = bankId ? appOf(bankId) : undefined;
  if (!app) throw new Error(`no app data for bank "${bankId}"`);
  const opener = o.opener ?? urlOpener();
  try {
    await opener.open(app.scheme);
  } catch {
    await opener.open(app.storeUrl);
  }
}
