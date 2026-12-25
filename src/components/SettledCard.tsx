import { View } from 'react-native';
import { List } from './List';
import { ListRow } from './ListRow';
import { Press } from './primitives/Pressable';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { notFromMember, settledUpWith } from '@/i18n/compose';
import { t } from '@/i18n';

// prototype/parts/areas/money-screens.html SettledRow on a payment's page (Clarity C8): a payment between members that settled up counts in no figure; one link takes it back.
export function SettledCard({ name, received, onTakeBack }: { name: string; received: boolean; onTakeBack: () => void }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  return (
    <View style={{ marginTop: 16 }}>
      <List card>
        <ListRow
          two wrap title={settledUpWith(name, lang)} tile={{ icon: 'check', color: color.brand }}
          subNode={
            <>
              <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{t('not-counted-as-spending-or-income', lang)}</Txt>
              <Press onPress={onTakeBack} hitSlop={12} style={{ alignSelf: 'flex-start', marginTop: 2 }}>
                <Txt weight="500" color={color.brand} textStyle={{ fontSize: 14, lineHeight: 20 }}>{received ? notFromMember(name, lang) : t('not-this-one', lang)}</Txt>
              </Press>
            </>
          }
        />
      </List>
    </View>
  );
}
