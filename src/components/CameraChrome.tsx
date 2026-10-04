import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';

// prototype/parts/1-head.html:382-391 (.camera/.guide/.hint/.ctrls/.shutter/.ctl): a fixed dark camera
// chrome, identical in both app themes already (theme/tokens.ts's `camera` token). These translucent
// white overlays are one-off values the prototype never tokenized either (baked straight into those
// CSS rules, not a `--color-*` custom property) — kept as local literals here rather than inventing
// new design tokens for a single screen. DIM_35 (the black dim) lives in '@/lib/theme' instead: Shell
// (AppProviders.tsx) composites it too, over its full-bleed strip above this screen.
export const WHITE_90 = 'rgba(255,255,255,0.9)'; // eslint-disable-line design
export const WHITE_70 = 'rgba(255,255,255,0.7)'; // eslint-disable-line design
export const WHITE_35 = 'rgba(255,255,255,0.35)'; // eslint-disable-line design
export const WHITE_15 = 'rgba(255,255,255,0.15)'; // eslint-disable-line design
export const WHITE = '#fff'; // eslint-disable-line design

export function CamControl({ name, label, onPress }: { name: IconName; label: string; onPress: () => void }) {
  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: WHITE_15, alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name={name} color={WHITE} />
    </Press>
  );
}

