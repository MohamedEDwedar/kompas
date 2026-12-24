import type { Href } from 'expo-router';

/**
 * A product's page. expo-router decodes a path parameter twice (its path parser, then useLocalSearchParams), so a
 * percent sign is encoded once more: a name like "Cola%41" would otherwise reach the page as "ColaA".
 */
export const productHref = (key: string) => `/money/product/${encodeURIComponent(key.replaceAll('%', '%25'))}` as Href;
