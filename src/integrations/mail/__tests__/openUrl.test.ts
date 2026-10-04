import { mailUrl } from '@/hooks/useTasks';

// Step 0 (adapter conversions, Task 8): the "open this message" URLs, recorded from the pre-conversion code.
test('open-message URLs for every provider case', () => {
  expect(mailUrl('gmail_api', '18c9', 'me+x@gmail.com')).toBe('https://mail.google.com/mail/?authuser=me%2Bx%40gmail.com#all/18c9');
  expect(mailUrl('gmail_api', '18c9')).toBe('https://mail.google.com/mail/u/0/#all/18c9');
  expect(mailUrl('graph', 'AAMk/AD+x=', 'me@outlook.com', 'consumer')).toBe('https://outlook.live.com/mail/0/inbox/id/AAMk%2FAD%2Bx%3D');
  expect(mailUrl('graph', 'AAMk/AD+x=', 'me@corp.nl', 'work')).toBe('https://outlook.office.com/mail/deeplink/read/AAMk%2FAD%2Bx%3D');
  expect(mailUrl('graph', 'AAMk/AD+x=', 'me@corp.nl')).toBe('https://outlook.office.com/mail/deeplink/read/AAMk%2FAD%2Bx%3D');
  expect(mailUrl('graph', 'AAMk/AD+x=', 'me@hotmail.com')).toBe('https://outlook.live.com/mail/0/inbox/id/AAMk%2FAD%2Bx%3D');
  expect(mailUrl('graph', 'AAMk/AD+x=')).toBe('https://outlook.live.com/mail/0/inbox/id/AAMk%2FAD%2Bx%3D');
});
