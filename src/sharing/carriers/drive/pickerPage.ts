/**
 * The page the Picker host loads in a WebView: the Google Picker for folders only, which grants this app the folder under the
 * `drive.file` scope. It posts `{action:'picked',id}` or `{action:'cancel'}` back to the app. Values are embedded as JSON with
 * `<` escaped, so none can end the script tag.
 */
const embed = (v: string) => JSON.stringify(v).replace(/</g, '\\u003c');

export const pickerHtml = ({ token, apiKey, appId }: { token: string; apiKey: string; appId: string }): string => `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0">
<script>
function send(m) { window.ReactNativeWebView.postMessage(JSON.stringify(m)); }
function onApiLoad() { gapi.load('picker', { callback: build, onerror: function () { send({ action: 'cancel' }); } }); }
function build() {
  var view = new google.picker.DocsView(google.picker.ViewId.FOLDERS);
  view.setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes('application/vnd.google-apps.folder');
  new google.picker.PickerBuilder()
    .addView(view)
    .setOAuthToken(${embed(token)})
    .setDeveloperKey(${embed(apiKey)})
    .setAppId(${embed(appId)})
    .setCallback(function (d) {
      if (d.action === google.picker.Action.PICKED) send({ action: 'picked', id: d.docs[0].id });
      else if (d.action === google.picker.Action.CANCEL) send({ action: 'cancel' });
    })
    .build().setVisible(true);
}
</script>
<script src="https://apis.google.com/js/api.js" async defer onload="onApiLoad()" onerror="send({action:'cancel'})"></script>
</body></html>`;
