import { render } from '@testing-library/react-native';
import { NotificationCard } from '../NotificationCard';

test('renders app line, title, body and optional action', async () => {
  const { getByText, queryByText } = await render(<NotificationCard app="Kompas · nu" title="€ 23 vandaag" body="Nog 11 dagen." />);
  expect(getByText('Kompas · nu')).toBeTruthy();
  expect(getByText('€ 23 vandaag')).toBeTruthy();
  expect(getByText('Nog 11 dagen.')).toBeTruthy();
  expect(queryByText('Beslissen')).toBeNull();
});

test('renders the action line when provided', async () => {
  const { getByText } = await render(<NotificationCard app="Kompas · 08:00" title="Sneakers € 80 — beslis nu" body="Past binnen wat je vandaag kunt uitgeven (€ 23)." action="Beslissen" />);
  expect(getByText('Beslissen')).toBeTruthy();
});
