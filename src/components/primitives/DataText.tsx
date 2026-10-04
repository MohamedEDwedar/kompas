import { Txt, type TxtProps } from './Txt';
import { useSession } from '@/state/session';

// A name the owner's data carries (a list, an item), `translate="no" dir="auto"` in the prototype: Latin letters in the
// Arabic UI read left-to-right (and are cut off at their end), in the Arabic UI's face. A name that is a box of its own in a
// row (an item's) sits at the start edge of it; a `block` one (a screen title) fills its line and starts at its left.
// Arabic letters and every other language are plain Txt.
const ARABIC_LETTER = /[؀-ۿ]/;
export function DataText({ children, block, textStyle, ...rest }: Omit<TxtProps, 'children'> & { children: string; block?: boolean }) {
  const lang = useSession((s) => s.lang);
  const latin = lang === 'ar' && !ARABIC_LETTER.test(children);
  const dir = latin ? { direction: 'ltr' as const, writingDirection: 'ltr' as const, ...(block ? { textAlign: 'left' as const } : { alignSelf: 'flex-start' as const }) } : null;
  return <Txt {...rest} textStyle={dir ? [textStyle, dir] : textStyle}>{children}</Txt>;
}
