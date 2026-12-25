import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Press } from './primitives/Pressable';
import { RowChevron } from './Icon';
import type { IconName } from './icons.gen';
import { Tile } from './Tile';
import { Chip } from './Chip';
import { textEnd } from './Table';
import { useTheme, statusColor } from '@/lib/theme';
import { firstStrongDir } from '@/lib/bidi';
import { useSession } from '@/state/session';

export function ListRow({ title, titleLtr, titleColor, sub, subLtr, tile, value, valueTone = 'default', valueLtr, chevron, wrap, onPress, right, action, chip, chips, two, after, autoDir, subNode }: {
  title: string;
  // An address/handle title that must not mirror (Settings > E-mail's mailbox address), like valueLtr.
  titleLtr?: boolean;
  // `.name[dir=auto]` (a title read from mail): the title takes its own first strong character's direction and alignment,
  // the row itself stays mirrored.
  autoDir?: boolean;
  // An action row inside a card (`.name.c-action`: Settings → AI's Test connection): the title in brand.
  titleColor?: string;
  sub?: string;
  // The second line built by the caller (Agenda's separators sit between two column gaps); replaces `sub` and `after`.
  subNode?: ReactNode;
  // A technical second line that must not mirror (Settings → AI's "DeepSeek · deepseek-chat", `.l2[dir=ltr]`).
  subLtr?: boolean;
  tile?: { icon: IconName; color: string };
  value?: string;
  valueTone?: 'default' | 'tight' | 'over';
  // Notifications' "Stille uren" row (22:00 – 07:00, prototype/parts/4-insights-settings.html:267)
  // forces the time range LTR the same way LtrText does elsewhere, independent of the app language.
  valueLtr?: boolean;
  // `[id^="s-sharing-split"] .list .row .l1 .name{white-space:normal}`: the title and the value wrap instead of truncating (Plan, Shared, Outstanding).
  wrap?: boolean;
  chevron?: boolean;
  onPress?: () => void;
  right?: ReactNode;
  // A button beside the row that is not part of its press (`.row > button.main + button.btn.text`: Sources' Reconnect).
  action?: ReactNode;
  // l1's inline status/plain chip (`.row .main .l1 .chip`, e.g. Screen/SettingsBanks' "verbonden"/
  // "verloopt over 3 dagen" or Screen/SettingsBank's "betaal"/"spaar") — separate from `right`, which is
  // the row's trailing end (Screen/SettingsBanks' rows use both: an l1 chip AND a trailing chevron).
  chip?: { label: string; status?: 'fine' | 'tight' | 'over'; icon?: IconName };
  // Several l1 chips in a row (Screen/Todo's "Urgent" + "Klopt dit?"); `chip` is the one-chip shorthand.
  chips?: { label: string; status?: 'fine' | 'tight' | 'over'; icon?: IconName }[];
  // More parts of the second line, after `sub` (Sharing: the `.by` marker, the "only on this phone" chip), column-gap 8.
  after?: ReactNode;
  // `.row.two` (`--size-row-2`, 64px) for a title+sub two-line row instead of the 56px default.
  two?: boolean;
}) {
  const { color, size } = useTheme();
  const td = autoDir ? firstStrongDir(title) : null;
  const tdStyle = td ? { direction: td, writingDirection: td, textAlign: td === 'ltr' ? 'left' : 'right' } as const : undefined;
  const valueColor = valueTone === 'default' ? color['ink-2'] : statusColor(valueTone).fg;
  const body = (
    // prototype/parts/1-head.html:218 `.row{min-height:var(--size-row);padding:8px 0}` — task-9
    // fix-round-4: without the vertical padding, a two-line title+sub (as receipt-detail's own
    // transaction row) fits under the 56px min-height and never reaches the real (padding-inclusive)
    // 64px the border-box row renders at.
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: two ? size['row-2'] : size.row, paddingVertical: 8, width: '100%' }}>
      {tile && <Tile icon={tile.icon} color={tile.color} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {titleLtr
            ? <LtrText weight="500" numberOfLines={1} textStyle={{ flexShrink: 1 }}>{title}</LtrText>
            : <Txt weight="500" color={titleColor} numberOfLines={wrap ? undefined : 1} textStyle={[{ flexShrink: 1 }, tdStyle]}>{title}</Txt>}
          {(chips ?? (chip ? [chip] : [])).map((c) => <Chip key={c.label} sm ci={!!c.icon} icon={c.icon} label={c.label} variant={c.status ? 'status' : 'default'} status={c.status} />)}
        </View>
        {/* prototype/parts/1-head.html:222 `.row .main .l2{flex-wrap:wrap}` — l2 wraps rather than
            truncating, unconditionally (only l1's `.name` gets `text-overflow:ellipsis`, line 221).
            Fix-round-1 (controller review): the earlier `two`-gated version only wrapped 64px rows;
            confirmed with the full visual gate that ReceiptDetail's own short `sub` (its only other
            caller, default height, never long enough to overflow either way) doesn't move. */}
        {subNode ? subNode : after ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2, marginTop: 2 }}>
            {sub ? <Txt style="meta" color={color['ink-2']}>{sub}</Txt> : null}
            {after}
          </View>
        ) : sub && (subLtr
          ? <LtrText style="meta" color={color['ink-2']} textStyle={{ marginTop: 2, alignSelf: 'flex-start' }}>{sub}</LtrText>
          : <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{sub}</Txt>)}
      </View>
      {right ?? (
        <>
          {value && <RowValue ltr={valueLtr} color={valueColor} wrap={wrap}>{value}</RowValue>}
          {chevron && <RowChevron />}
        </>
      )}
    </View>
  );
  const main = onPress ? <Press onPress={onPress} style={action ? { flex: 1, minWidth: 0 } : undefined}>{body}</Press> : body;
  return action ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, width: '100%' }}>{main}{action}</View> : main;
}

// 1-head.html:411 `.row .val{font-size:13px;line-height:18px;text-align:end;max-width:48%}` in ink-2: a row's value. Also for a
// `right` slot that pairs the value with a button (Settings → AI's key and model rows). `ltr` for a key, model id
// or IBAN that must not mirror.
export function RowValue({ ltr, color, wrap, children }: { ltr?: boolean; color?: string; wrap?: boolean; children: string }) {
  const { color: c } = useTheme();
  const lang = useSession((s) => s.lang);
  const T = ltr ? LtrText : Txt;
  return <T style="small" color={color ?? c['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18, maxWidth: '48%', textAlign: ltr ? 'right' : textEnd(lang) }} numberOfLines={wrap ? undefined : 1}>{children}</T>;
}
