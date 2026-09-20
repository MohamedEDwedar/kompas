import { View } from 'react-native';
import { Card } from './Card';
import { useTheme } from '@/lib/theme';

// prototype/parts/1-head.html:392-393 `.receipt-thumb`/`.receipt-thumb i`: a 96×140 sheet card (reuses
// Card's background+shadow, 8px radius instead of Card's own 16px) with grey 4px bars standing in for
// lines of receipt text. The processing screen shows all 8 lines full opacity; the failed screen
// (prototype/parts/4b-extra-screens.html Screen/ScanFailed) reuses the same card at 50% opacity with
// only its first 6 lines — its own markup simply has fewer `<i>` tags, not a generic "N of 8" trim.
const PROCESSING_WIDTHS = ['60%', '100%', '100%', '80%', '100%', '50%', '100%', '70%'];
const FAILED_WIDTHS = ['60%', '100%', '100%', '80%', '100%', '50%'];

export function ReceiptThumb({ failed }: { failed?: boolean }) {
  const { color, radius } = useTheme();
  const widths = failed ? FAILED_WIDTHS : PROCESSING_WIDTHS;
  return (
    <Card
      padded={false}
      style={{ width: 96, height: 140, borderRadius: radius.chip, alignSelf: 'center', marginTop: 32, marginBottom: 24, opacity: failed ? 0.5 : 1, gap: 6, padding: 10 }}
    >
      {widths.map((w, i) => (
        <View key={i} style={{ height: 4, borderRadius: 2, backgroundColor: color.rule, width: w as `${number}%` }} />
      ))}
    </Card>
  );
}
