import { render, fireEvent, act } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Chat } from '../Chat';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { isolateAmounts } from '@/i18n';
import { arText } from '@/test-utils/arabic';

// prototype/parts/4c-extra-screens.html Screen/Chat-Live, served at /chat?state=live&demo=1: the real
// useChat (not mocked) in demo with state `live` renders exactly the frame's thread — a model answer about
// snacks and a wishlist question still being looked up.
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/hooks/useToday', () => ({ useToday: () => ({ data: { categories: [] } }) }));

const FRAME: Record<Lang, { q1: string; a1: string; src1: string; q2: string; pending: string; src2: string; suggestions: string[]; dialog: string }> = {
  nl: {
    q1: 'Hoeveel gaf ik vorige periode uit aan snacks?',
    a1: 'Vorige periode gaf je € 41,20 uit aan snacks op je bonnen, en € 18,40 aan drank.',
    src1: 'opgezocht: bonnen deze periode',
    q2: 'Zet een koptelefoon van € 249 op mijn wensen',
    pending: 'Kompas zoekt het op…',
    src2: 'opgezocht: wensen',
    suggestions: ['Waar ging mijn geld heen deze periode?', 'Wat gebeurt er als ik de sportschool opzeg?', 'Waar gaf ik in boodschappen het meest aan uit?'],
    dialog: 'Koptelefoon · € 249,00. De assistent past alleen iets aan als je dat toestaat.',
  },
  en: {
    q1: 'How much did I spend on snacks last period?',
    a1: 'Last period you spent €41.20 on snacks on your receipts, and €18.40 on drinks.',
    src1: 'looked up: receipts this period',
    q2: 'Put headphones of €249 on my wishes',
    pending: 'Kompas is looking it up…',
    src2: 'looked up: wishes',
    suggestions: ['Where did my money go this period?', 'What happens if I cancel the gym?', 'What did I spend most on in groceries?'],
    dialog: 'Headphones · €249.00. The Assistant only changes something if you allow it.',
  },
  ar: {
    q1: 'كم أنفقت على الوجبات الخفيفة في الفترة السابقة؟',
    a1: arText('في الفترة السابقة أنفقت ٤١٫٢٠ يورو على الوجبات الخفيفة في إيصالاتك، و١٨٫٤٠ يورو على المشروبات.'),
    src1: 'تم البحث: إيصالات هذه الفترة',
    q2: arText('ضع سماعات بقيمة ٢٤٩ يورو في أمنياتي'),
    pending: 'كومباس يبحث…',
    src2: 'تم البحث: الأمنيات',
    suggestions: ['أين ذهبت نقودي هذه الفترة؟', 'ماذا يحدث إذا ألغيت النادي الرياضي؟', 'على ماذا أنفقت الأكثر في البقالة؟'],
    dialog: arText('سماعات · ٢٤٩٫٠٠ يورو. لا تغيّر المحادثة شيئًا إلا إذا سمحت بذلك.'),
  },
};

function renderLive(lang: Lang) {
  useSession.setState({ demo: true, state: 'live', lang });
  return render(withSafeArea(withQueryClient(<Chat />)));
}

// The toast hides itself on a timer; fake timers keep it from outliving the test.
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  useSession.setState({ demo: false, state: null, lang: 'en' });
  useOverlay.setState({ dialog: null, toast: null });
  mockPush.mockClear();
});

test.each(['nl', 'en', 'ar'] as const)('%s: the thread is the frame — two questions, a finished answer, a pending one, both sources', async (lang) => {
  const f = FRAME[lang];
  const { getByTestId, getAllByText, getByText, queryByTestId } = await renderLive(lang);
  expect(getByTestId('screen-chat-live')).toBeTruthy();
  // Arabic text LTR-isolates every amount (Txt, prototype 9-i18n.html localizeNumbers), so "٤١٫٢٠ يورو" arrives wrapped.
  const wanted = [f.q1, f.a1, f.src1, f.q2, f.pending, f.src2].map((s) => (lang === 'ar' ? isolateAmounts(s, 'ar') : s));
  // A regex meets the text as the query normalises it, whitespace collapsed: Arabic's no-break space before يورو is a space there.
  const found = getAllByText(new RegExp(`^(${wanted.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\u00a0/g, ' ')).join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
  // A model answer has no figure card; the pending line is the in-progress look (ink-3).
  expect(queryByTestId('answer-fig')).toBeNull();
  expect(getByTestId('answer-pending').children[0]).toBe(f.pending);
  for (const s of f.suggestions) expect(getByText(s)).toBeTruthy();
});

test('the three suggestion chips show and a chip toasts "Question sent"', async () => {
  const { getAllByTestId, getByText } = await renderLive('en');
  expect(getAllByTestId('suggest-pill')).toHaveLength(3);
  await fireEvent.press(getByText(FRAME.en.suggestions[0]));
  expect(mockPush).not.toHaveBeenCalled();
  expect(useOverlay.getState().toast?.text).toBe('Question sent');
});

// The frame's send button opens Dialog/chat-confirm (`openDialog('dlg-chat-confirm')`).
test('the send button opens the chat-confirm dialog for the headphones', async () => {
  const { getByLabelText } = await renderLive('en');
  await act(async () => { await fireEvent.press(getByLabelText('Send')); });
  const d = useOverlay.getState().dialog;
  expect(d?.id).toBe('chat-confirm');
  expect(d?.props).toEqual(expect.objectContaining({ title: 'Add to your wishes?', body: FRAME.en.dialog }));
});
