import { Redirect } from 'expo-router';

// nl.kompas.app:/auth/share-callback (Drive) and kompas://auth/share-callback (OneDrive): a carrier consent's redirect. expo-auth-session reads the
// code from the browser session itself; if Android hands the redirect to the app instead, land back on Settings → Household.
export default function Screen() {
  return <Redirect href="/settings/household" />;
}
