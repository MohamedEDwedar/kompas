import { useContext } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { DataText } from './primitives/DataText';
import { Press } from './primitives/Pressable';
import { Chip } from './Chip';
import { ListSeparatorContext } from './List';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { textEnd } from '@/lib/bidi';
import { t } from '@/i18n';

// prototype DueRow (`.row.two`, no tile and no chevron): Plan → Due, and Today's Coming up, whose rows have only the amount at the end.
// Certain and Likely are neutral chips: a status colour means budget status, and "Not enough" is one.
function DueRowImpl({ title, when, certainty, amount, leftAfter, short, onPress }: {
  title: string;
  /** The day, with "Notice deadline" or a time after it (compose.ts taskMeta). */
  when: string;
  /** The word on the chip, already in the language. */
  certainty?: string | null;
  /** Null: nothing at the end (a notice deadline, an appointment). */
  amount: string | null;
  leftAfter?: string | null;
  /** The balance does not cover it: "Not enough" stands where what is left would. */
  short?: boolean;
  onPress?: () => void;
}) {
  const { color, size } = useTheme();
  const lang = useSession((s) => s.lang);
  const separator = useContext(ListSeparatorContext);
  const box = [{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' } as const, separator && { borderTopWidth: 1, borderTopColor: color.rule }];
  const body = (
    <>
      <View style={{ flex: 1, minWidth: 0 }}>
        <DataText weight="500" numberOfLines={1}>{title}</DataText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2, marginTop: 2 }}>
          <Txt style="meta" color={color['ink-2']}>{when}</Txt>
          {certainty ? <Chip sm label={certainty} /> : null}
        </View>
      </View>
      {amount != null && (
        // At large text the name keeps its part of the row: this column takes at most 55 % and its last line wraps at the end edge.
        <View testID="due-row-end" style={{ alignItems: 'flex-end', flexShrink: 1, maxWidth: '55%' }}>
          <LtrText style="amount">{amount}</LtrText>
          {short ? (
            // A row of its own: a chip sits at the start of a column, this one ends with the amount.
            <View style={{ flexDirection: 'row' }}><Chip sm variant="status" status="over" label={t('not-enough', lang)} /></View>
          ) : leftAfter != null ? (
            <Txt style="meta" color={color['ink-2']} textStyle={{ textAlign: textEnd(lang) }}>{t('left-after', lang)} <Txt style="meta" numeric color={color['ink-2']}>{leftAfter}</Txt></Txt>
          ) : null}
        </View>
      )}
    </>
  );
  return onPress ? <Press onPress={onPress} style={box}>{body}</Press> : <View style={box}>{body}</View>;
}
// Draws its own List separator (List.tsx ListSeparatorContext): a row with a chip is 65 px after the first, as in the prototype.
export const DueRow = Object.assign(DueRowImpl, { ownsSeparator: true as const });
