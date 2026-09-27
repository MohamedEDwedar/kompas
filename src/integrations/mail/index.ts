import { gmail } from './gmail';
import { graph } from './graph';
import type { MailProvider } from './types';

export { gmail, graph };
export { htmlToText } from './htmlToText';
export * from './types';
export const providers: Record<MailProvider['id'], MailProvider> = { gmail_api: gmail, graph };
export { redact } from './redact';
export { classify, classifyByRules, EXTRACTABLE, type MailClass } from './classify';
export { extract, ExtractionSchema, type Extraction } from './extract';
