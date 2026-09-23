import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Card } from './Card';
import { Chip } from './Chip';
import { useTheme } from '@/lib/theme';

// prototype/parts/4-insights-settings.html:24, 4c-extra-screens.html:83 `data-component="Narration"`:
// a plain `.card` (padding 14 16) with an optional tool chip, the LLM prose paragraph, and an
// optional link. Link is Press+Txt (ruling 4), never Button variant="text".
export function Narration({ toolChip, text, link, fontSize = 16 }: { toolChip?: string; text: string; link?: { label: string; onPress: () => void }; fontSize?: 15 | 16 }) {
  const { color } = useTheme();
  return (
    <Card style={{ paddingVertical: 14 }}>
      {toolChip && <Chip label={toolChip} sm />}
      <Txt textStyle={toolChip ? { fontSize, lineHeight: 24, marginTop: 8 } : { fontSize, lineHeight: 24 }}>{text}</Txt>
      {link && (
        <Press onPress={link.onPress} style={{ alignSelf: 'flex-start', marginTop: 8 }}>
          <Txt weight="500" color={color.brand} textStyle={{ fontSize: 14, lineHeight: 20 }}>{link.label}</Txt>
        </Press>
      )}
    </Card>
  );
}
