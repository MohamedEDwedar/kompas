import { View } from 'react-native';
import { Chip } from './Chip';
import { t } from '@/i18n';
import type { Scope } from '@/sharing/scope';

const CHOICES: Scope[] = ['all', 'mine', 'shared'];

// prototype ScopeChips: All · Mine · Shared, shown only in a household.
export function ScopeChips({ value, onChange }: { value: Scope; onChange: (scope: Scope) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
      {CHOICES.map((c) => <Chip key={c} variant="filter" label={t(c)} pressed={c === value} onPress={() => onChange(c)} />)}
    </View>
  );
}
