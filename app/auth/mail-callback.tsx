import { Redirect } from 'expo-router';

// kompas://auth/mail-callback (Outlook) and nl.kompas.app:/auth/mail-callback (Gmail): the mailbox consent's redirect. expo-auth-session reads the code from
// the browser session itself; if Android hands the redirect to the app instead, land back on Settings → E-mail.
export default function Screen() {
  return <Redirect href="/settings/sources/email" />;
}
