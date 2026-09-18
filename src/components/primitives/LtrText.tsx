import { Txt, type TxtProps } from './Txt';
export function LtrText(p: TxtProps) {
  return <Txt {...p} numeric textStyle={[{ direction: 'ltr', writingDirection: 'ltr' }, p.textStyle]} />;
}
