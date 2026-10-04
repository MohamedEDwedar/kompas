export { gmail } from './providers/gmail';
export { graph } from './providers/graph';
export { descriptors, isMailProviderId, mailProviderOf, mailProviders } from './registry';
export { htmlToText } from './htmlToText';
export * from './types';
export { redact } from './redact';
export { classify, classifyByRules, EXTRACTABLE, type MailClass } from './classify';
export { extract, ExtractionSchema, type Extraction } from './extract';
