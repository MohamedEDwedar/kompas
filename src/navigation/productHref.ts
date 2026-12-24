import type { Href } from 'expo-router';
import { pathParam } from './pathParam';

/** A product's page. */
export const productHref = (key: string) => `/money/product/${pathParam(key)}` as Href;
