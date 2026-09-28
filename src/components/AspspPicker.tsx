import { List } from './List';
import { ListRow } from './ListRow';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

// prototype/parts/4c-extra-screens.html:146-153 `data-component="AspspPicker"` — a `.list.card` of
// bare `.row`s (56px, no `two`): Tile bank icon, name, ABN AMRO's own row adds a `chip sm` "al
// gekoppeld", every row ends in a chevron that opens the consent dialog.
export function AspspPicker({ banks, onPick }: { banks: { id: string; name: string; tileColor: string; linked?: boolean }[]; onPick: (id: string) => void }) {
  const lang = useSession((s) => s.lang);
  return (
    <List card>
      {banks.map((bank) => (
        <ListRow
          key={bank.id}
          title={bank.name}
          tile={{ icon: 'bank', color: bank.tileColor }}
          chip={bank.linked ? { label: t('already-connected', lang) } : undefined}
          chevron
          onPress={() => onPick(bank.id)}
        />
      ))}
    </List>
  );
}
