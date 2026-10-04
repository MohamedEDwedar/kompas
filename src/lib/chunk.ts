/** Slices of at most `size` items (default 500: far below SQLite's variable limit for an `IN (…)` list). */
export const chunks = <T>(xs: T[], size = 500): T[][] => Array.from({ length: Math.ceil(xs.length / size) }, (_, i) => xs.slice(i * size, i * size + size));
