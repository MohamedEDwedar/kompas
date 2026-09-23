import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Icon } from '@/components/Icon';
import { Field } from '@/components/Field';
import { Button } from '@/components/Button';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useAiSettings } from '@/hooks/useSettingsDemo';
import { t, tr } from '@/i18n';

// prototype/parts/4-insights-settings.html:203-221 Screen/SettingsAI. Only the first task row
// ("Categoriseren") carries an onclick (`openSheet('sh-provider')`) in the prototype — the other four
// are plain buttons with a chevron and no handler — so only that row opens ProviderPicker here too
// (ruling 0: reproduce, don't invent behaviour the prototype doesn't have).
export function Ai() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { openSheet } = useOverlay();
  const { tasks, keyLabel, keyMasked, keyPlaceholder } = useAiSettings();

  return (
    <View testID="screen-settings-ai" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('instellingen', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{tr('AI', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>
          {t('kompas-stuurt-alleen-winkelnamen-artikelnamen-en', lang)}
        </Txt>

        <SectionHeader title={t('per-taak', lang)} />
        <List card>
          {tasks.map((task, i) => (
            <ListRow
              key={task.key}
              title={task.label}
              right={
                <>
                  <LtrText style="small" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18, maxWidth: '48%' }} numberOfLines={1}>
                    {task.value}
                  </LtrText>
                  <Icon name="chev-r" color={color['ink-3']} />
                </>
              }
              onPress={i === 0 ? () => openSheet('provider', { task: task.key }) : undefined}
            />
          ))}
        </List>

        <SectionHeader title={t('aanbieders', lang)} />
        {/* Field's read-only box shows its value as text, so an unreadable key shows the placeholder there. */}
        <Field label={keyLabel} value={keyMasked || keyPlaceholder} readOnly ltr />
        <Button label={t('test', lang)} variant="secondary" style={{ marginTop: 16 }} onPress={() => openSheet('ai-test')} />
      </ScrollView>
    </View>
  );
}
