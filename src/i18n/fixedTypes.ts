import type { FixedType } from '@/engine/fixedContract';

// A fixed cost's type (an internal key) names itself by its own string id.
const TYPE_LABEL_ID: Record<FixedType, string> = { energy: 'energy', health_insurance: 'health-insurance', phone: 'phone', internet: 'internet', insurance: 'insurance', rent: 'rent', subscription: 'subscription', other: 'other' };
export const typeLabelId = (type: FixedType): string => TYPE_LABEL_ID[type];
