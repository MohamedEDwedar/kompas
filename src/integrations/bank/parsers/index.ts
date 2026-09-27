import { abnamro } from './abnamro';
import { generic } from './generic';
import type { IDescriptionParser } from './types';

export type { IDescriptionParser, ParsedDescription, ParserInput } from './types';

// Bank-specific knowledge lives only here: first match wins, generic matches every bank.
export const descriptionParsers: IDescriptionParser[] = [abnamro, generic];
export function parserFor(aspspName: string): IDescriptionParser {
  return descriptionParsers.find((p) => p.matches(aspspName)) ?? generic;
}
