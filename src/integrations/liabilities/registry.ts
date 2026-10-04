import type { Db } from '@/data/db';
import type { Extraction } from '@/integrations/mail/extract';
import { applyMailPurchase } from './bnplCommon';
import { payLaterProviders } from './paylater';

// Phase 6c Task 7 (phone spec §24.3): where a liability's facts come from, per provider. The bank path (its
// instalments in the "openstaand" category, Phase 4 updateLiabilitiesFromInstalments) works for every provider;
// the mail path is this registry; PSD2 access to a provider is not offered (no NL ASPSP for Klarna).
export interface LiabilitySource {
  id: string;
  displayName: string;
  paths: ('bank_inference' | 'mail' | 'manual')[];
  paymentMethods: Extraction['payment_method'][];
  onMailPurchase(db: Db, purchaseId: number, e: Extraction, now: Date): Promise<void>;
}

function bnplSource(id: LiabilitySource['id'], displayName: string): LiabilitySource {
  return {
    id, displayName, paths: ['bank_inference', 'mail', 'manual'], paymentMethods: [id as Extraction['payment_method']],
    onMailPurchase: (db, purchaseId, e, now) => applyMailPurchase(db, { id, displayName }, purchaseId, e, now),
  };
}

// The ids are the provider keys bank inference derives from the seed rules' names; the descriptors are config/paylater.json.
const ALL: LiabilitySource[] = payLaterProviders().filter((p) => p.paths.includes('mail') && p.extractionMethod).map((p) => bnplSource(p.id, p.name));

export const liabilitySources = {
  all: ALL,
  forPaymentMethod: (pm: string) => ALL.find((s) => s.paymentMethods.includes(pm as Extraction['payment_method'])),
};
