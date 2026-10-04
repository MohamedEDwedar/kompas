test('the notifications adapter imports no copy, store or feature code', () => {
  const src = require('node:fs').readFileSync('src/platform/providers/notifications.ts', 'utf8');
  expect(src).not.toMatch(/from\s+['"]@\/(i18n|services|state)/);
  expect(src).not.toMatch(/useSession|alertCopy/);
});
