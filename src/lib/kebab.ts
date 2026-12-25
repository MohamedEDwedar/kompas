/** A demo state as its frame writes it: `sharedOwe` is `today-shared-owe`. */
export const kebab = (state: string): string => state.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
