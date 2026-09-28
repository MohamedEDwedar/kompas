import fs from 'fs';
import path from 'path';

// AGENTS.md §3: never type a spacing, radius or font size by hand. The review found these in the drawer, the
// Te doen and Inbox screens and Settings → AI; each now comes from a theme token or the component that owns the
// prototype class (BrandBar's `.wordmark`, EmptyState's screen-level padding, ListRow's `.row .val`).
const SRC = path.join(__dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(SRC, f), 'utf8');

test.each([
  ['components/sheets/Menu.tsx', [/fontSize:\s*\d/, /minWidth:\s*\d/, /height:\s*22\b/, /paddingHorizontal:\s*7\b/, /borderRadius:\s*\d/, /lineHeight:\s*\d/]],
  ['screens/Todo.tsx', [/paddingTop=\{\d/, /paddingBottom:\s*\d/]],
  ['screens/Inbox.tsx', [/paddingTop=\{\d/, /paddingBottom:\s*\d/]],
  ['screens/settings/Ai.tsx', [/fontSize:\s*\d/, /lineHeight:\s*\d/, /maxWidth:\s*'/]],
] as const)('%s types no size by hand', (file, patterns) => {
  const src = read(file);
  for (const p of patterns) expect(src).not.toMatch(p);
});
