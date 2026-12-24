import app from '../../app.json';

test('S2: Android Auto Backup is off (the database must not reach the Google backup)', () => {
  expect((app.expo.android as { allowBackup?: boolean }).allowBackup).toBe(false);
});

// Only the generated theme is tested here; that the labels are whole on Android is seen in the emulator smoke test's screenshots.
test('the Android theme makes text break lines on the widths React Native measured', () => {
  const plugin = './plugins/withAdvanceTextWidth';
  expect(app.expo.plugins).toContain(plugin);
  const { setAdvanceTextWidth } = require('../../plugins/withAdvanceTextWidth');
  const kept = { $: { name: 'android:editTextBackground' }, _: '@drawable/rn_edit_text_material' };
  const theme = { $: { name: 'AppTheme', parent: 'Theme.AppCompat.DayNight.NoActionBar' }, item: [kept] };
  expect(setAdvanceTextWidth({ resources: { style: [theme] } }).resources.style).toEqual([
    { ...theme, item: [kept, { $: { name: 'android:useBoundsForWidth' }, _: 'false' }] },
  ]);
});
