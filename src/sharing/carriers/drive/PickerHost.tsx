import { useEffect, useState } from 'react';
import { Modal } from 'react-native';
import { WebView } from 'react-native-webview';
import { subscribePicker, type PickRequest } from './picker';
import { pickerHtml } from './pickerPage';

/** Mount once at the app root: shows the Google Picker in a full-screen modal while a carrier asks for a folder. No text of its own. */
export function PickerHost() {
  const [req, setReq] = useState<PickRequest | null>(null);
  useEffect(() => {
    subscribePicker(setReq);
    return () => subscribePicker(null);
  }, []);
  const close = (msg: string | null) => { req?.done(msg); setReq(null); };
  return (
    <Modal visible={!!req} animationType="slide" onRequestClose={() => close(null)}>
      {req && (
        <WebView
          originWhitelist={['*']}
          source={{ html: pickerHtml(req), baseUrl: 'https://localhost' }}
          javaScriptEnabled
          onMessage={(e) => { const m = e.nativeEvent.data; if (m.includes('"picked"') || m.includes('"cancel"')) close(m); }}
        />
      )}
    </Modal>
  );
}
