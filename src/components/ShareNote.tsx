import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';

// prototype/parts/7b-extra-js.html ShareNote (Clarity C8, ruling G-5): in a household one line says which figures on the page count your share and which stay whole.
export function ShareNote({ text, centred }: { text: string; centred?: boolean }) {
  const { color } = useTheme();
  return <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4, ...(centred && { textAlign: 'center' }) }}>{text}</Txt>;
}
