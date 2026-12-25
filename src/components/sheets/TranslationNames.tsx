import { useState } from 'react';
import { View } from 'react-native';
import { useTranslationSettings } from '@/hooks/useTranslationSettings';
import { t } from '@/i18n';
import { log, safeErr } from '@/lib/log';
import { useTheme } from '@/lib/theme';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { Button } from '../Button';
import { IconButton } from '../IconButton';
import { List } from '../List';
import { TextField } from '../primitives/Field';
import { Txt } from '../primitives/Txt';
import { useSheetSticky } from '../Sheet';

// prototype Sheet/TranslationNames (kompas-ui-spec.md §5.56): whole names that are held back from a text that goes to be
// translated. Nothing changes before Save; a list nobody can read (S-32) is replaced by what is written here, but not by nothing.
const typed = (text: string): string[] => text.split(/[,;\n،؛]/).map((n) => n.trim()).filter(Boolean);
const plus = (names: readonly string[], text: string): string[] => [...new Set([...names, ...typed(text)])];

function Form({ had, save }: { had: string[] | null; save: (names: readonly string[], shown: readonly string[]) => Promise<void> }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const [read] = useState(had); // as the sheet opened
  const [names, setNames] = useState<string[]>(had ?? []);
  const [text, setText] = useState('');
  const all = plus(names, text);
  const add = () => { setNames(all); setText(''); };
  const onSave = () => {
    add(); // a name that was typed and not added yet belongs to the list too
    save(all, read ?? []).then(
      () => { closeSheet(); showToast(t('saved', lang)); },
      (e: unknown) => { log.error('translationNames save failed', safeErr(e)); showToast(t('couldn-t-save-try-again', lang)); },
    );
  };
  useSheetSticky(<Button label={t('save', lang)} variant="primary" disabled={read === null && !all.length} onPress={onSave} />);
  const meta = (id: string, marginTop: number) => <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop }}>{t(id, lang)}</Txt>;

  return (
    <>
      <Txt style="title">{t('never-sent-for-translation', lang)}</Txt>
      {meta('your-own-name-and-everyone-who-can-be-in-your-pa', 4)}
      {meta('write-each-name-twice-in-latin-and-in-arabic-scr', 8)}
      {names.length > 0 && (
        <View style={{ marginTop: 16 }}>
          <List card autoHeight>
            {names.map((n) => (
              <View key={n} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 }}>
                {/* Its own width at the row's start: a name in the other script does not move to the other side. */}
                <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-start' }}><Txt weight="500">{n}</Txt></View>
                <IconButton name="x" label={t('remove', lang)} onPress={() => setNames(names.filter((m) => m !== n))} />
              </View>
            ))}
          </List>
        </View>
      )}
      <TextField label={t('first-name-and-surname', lang)} value={text} onChangeText={setText} trailing={<Button label={t('add', lang)} variant="text" padding={0} onPress={add} />} />
      {meta('the-list-is-on-this-phone-and-in-your-encrypted-', 12)}
    </>
  );
}

export function TranslationNames() {
  const { state, saveNames } = useTranslationSettings();
  return state && <Form had={state.names} save={saveNames} />;
}
