// Every real route of the app (Clarity C3), the pattern as the file system gives it (`:name` for [name]). The completeness test
// (src/navigation/__tests__/routesComplete.test.ts) keeps this list equal to app/, and legacyTable.json never shadows one of them.
export const APP_ROUTES = [
  '/', '/money', '/money/transactions', '/money/transactions/:id', '/money/receipts', '/money/receipts/:id',
  '/money/category/:id', '/money/changed', '/money/product/:key',
  '/plan', '/plan/due', '/plan/income', '/plan/fixed', '/plan/fixed/:id', '/plan/savings', '/plan/budgets', '/plan/proposal',
  '/plan/wishlist', '/plan/outstanding', '/plan/shared',
  '/agenda', '/agenda/past',
  '/shopping', '/shopping/lists/:id', '/shopping/products', '/shopping/products/:sub', '/shopping/products/:sub/:product',
  '/shopping/shops', '/shopping/shops/:key',
  '/inbox', '/assistant', '/scan',
  '/settings', '/settings/sources', '/settings/sources/banks', '/settings/sources/banks/add', '/settings/sources/banks/:id',
  '/settings/sources/shops', '/settings/sources/shops/login/:source', '/settings/sources/email', '/settings/sources/email/senders',
  '/settings/sources/import', '/settings/sources/import/:bank',
  '/settings/assistant', '/settings/assistant/translation', '/settings/household', '/settings/household/invite', '/settings/household/join', '/settings/household/confirm',
  '/settings/backup', '/settings/notifications', '/settings/language', '/settings/about', '/settings/diagnostics', '/settings/diagnostics/log', '/settings/reset',
  '/bank/callback', '/auth/mail-callback', '/auth/share-callback', '/share-open',
] as const;
