import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Button } from '@/components/Button';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useReceiptSources, type ReceiptSourceRow } from '@/hooks/useSettingsDemo';
import { t } from '@/i18n';

// prototype/parts/4-insights-settings.html:174-188 (Screen/SettingsReceipts). Each row is `.row.two`
// (ListRow `two`, 64px; D1 ruling: min-height rows keep List's default -1px border trick — no `autoHeight`):
// a name + optional status chip on l1, a sub line on l2, and an optional text button on the right. Only
// Jumbo's "Inloggen" and e-mail's "Beheer" have a real destination in the prototype (`go('settings-webview')`
// / `go('settings-mail')`); Lidl/Albert Heijn's "Uitloggen" has no `onclick` at all there, so it stays
// inert here too rather than inventing a toast copy nothing in i18n defines (ruling 0 — task-5-brief.md
// says "text buttons toast in demo", but the prototype itself never wires Uitloggen to anything).
function SourceRow({ row, onAction }: { row: ReceiptSourceRow; onAction?: () => void }) {
  return (
    <ListRow
      two
      title={row.name}
      chip={row.status ? { label: row.status, status: 'fine' } : undefined}
      sub={row.sub}
      right={row.action && <Button label={row.action.label} variant="text" onPress={onAction} />}
    />
  );
}

export function Receipts() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const rows = useReceiptSources();
  if (!rows) return null;

  return (
    <View testID="screen-settings-receipts" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('instellingen', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('bonnen', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('elke-bron-levert-dezelfde-bon-een-nieuwe-winkel-', lang)}</Txt>
        <View style={{ marginTop: 16 }}>
          <List card>
            {rows.map((row) => (
              <SourceRow
                key={row.name}
                row={row}
                onAction={
                  row.action?.kind === 'login' ? () => router.push('/settings/receipts/login/jumbo')
                  : row.action?.kind === 'manage' ? () => router.push('/settings/mail')
                  : undefined
                }
              />
            ))}
          </List>
        </View>
      </ScrollView>
    </View>
  );
}
