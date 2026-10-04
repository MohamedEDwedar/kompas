// Jest globalSetup (package.json `jest.globalSetup`): every jest run uses UTC, like CI's ubuntu runner, so a
// test's result never depends on the developer's own zone. Set here, in the parent process, before any
// worker starts (workers inherit it); a test file cannot change it (its process.env is a sandbox copy).
// useInbox.test's Amsterdam-midnight cases only tell a host-local day bucket apart from the Amsterdam one
// on a host outside Europe/Amsterdam, so without this they passed the old code on an Amsterdam dev box.
module.exports = () => {
  // KOMPAS_TEST_TZ: tools/run-tests.mjs's *.tz.test pass (the zone-sensitive guards) picks a zone ten hours behind Amsterdam.
  process.env.TZ = process.env.KOMPAS_TEST_TZ || 'UTC';
};
