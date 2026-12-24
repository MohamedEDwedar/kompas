const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins');

// Android 15 and later: an app that targets API 35+ gets TextViews that break lines on the drawn width of the glyphs
// (`useBoundsForWidth`), while React Native 0.86 measures a <Text> on their advance widths. When the ink of a label ends
// a fraction of a pixel past the measured width ("Add bank", and many Arabic words), its last word goes to a second line
// that lies outside the view and is never seen. This theme item makes every TextView use the advance widths again, as
// before Android 15. React Native does the same itself from 0.88 (react/react-native#58280): remove this plugin then.
const ITEM = 'android:useBoundsForWidth';

function setAdvanceTextWidth(styles) {
  return AndroidConfig.Styles.assignStylesValue(styles, { add: true, parent: AndroidConfig.Styles.getAppThemeGroup(), name: ITEM, value: 'false' });
}

module.exports = (config) => withAndroidStyles(config, (c) => {
  c.modResults = setAdvanceTextWidth(c.modResults);
  return c;
});
module.exports.setAdvanceTextWidth = setAdvanceTextWidth;
