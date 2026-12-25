const { withMainActivity } = require('expo/config-plugins');

// Android draws a picture of the app when it goes to the background, shows it in the list of recent apps and keeps it on the
// phone. Every page holds amounts, names or received bank texts, so there is no such picture (Android 13 and later; an older
// Android has no way to leave out only that one). Screenshots that the owner takes still work, which FLAG_SECURE would stop.
const LINE = 'if (android.os.Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false)';

function addNoRecentsPicture(activity) {
  if (activity.includes(LINE)) return activity;
  const out = activity.replace(/^([ \t]*)super\.onCreate\((?:null|savedInstanceState)\)[ \t]*$/m, (line, indent) => `${line}\n${indent}${LINE}`);
  // The template changed: better no app than one that draws the picture again and nobody knows.
  if (out === activity) throw new Error('withNoRecentsPicture: MainActivity has no super.onCreate(...) line');
  return out;
}

module.exports = (config) => withMainActivity(config, (c) => {
  c.modResults.contents = addNoRecentsPicture(c.modResults.contents);
  return c;
});
module.exports.addNoRecentsPicture = addNoRecentsPicture;
