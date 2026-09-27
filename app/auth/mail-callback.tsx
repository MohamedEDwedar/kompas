import { Redirect } from 'expo-router';

// kompas://auth/mail-callback (Phase 6c): the mailbox consent's redirect. expo-auth-session reads the code from
// the browser session itself; if Android hands the redirect to the app instead, land back on Settings → E-mail.
export default function Screen() {
  return <Redirect href="/settings/mail" />;
}
