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

// Android draws a picture of the app in its list of recent apps, and keeps it: with the amounts, the names and the received
// texts of the page that was open. That the picture is empty is seen on a phone, not here.
test('Android keeps no picture of the app for the list of recent apps', () => {
  const plugin = './plugins/withNoRecentsPicture';
  expect(app.expo.plugins).toContain(plugin);
  const { addNoRecentsPicture } = require('../../plugins/withNoRecentsPicture');
  const activity = 'class MainActivity : ReactActivity() {\n  override fun onCreate(savedInstanceState: Bundle?) {\n    setTheme(R.style.AppTheme);\n    super.onCreate(null)\n  }\n}\n';
  const once = addNoRecentsPicture(activity);
  expect(once).toContain('    super.onCreate(null)\n    if (android.os.Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false)\n  }');
  expect(addNoRecentsPicture(once)).toBe(once); // a second prebuild over the first
  expect(() => addNoRecentsPicture('class MainActivity')).toThrow('MainActivity'); // a template that changed stops the build
});
