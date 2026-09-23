// Jest setupFile (package.json `jest.setupFiles`). react-native's index exports its components as lazy
// getters (`get ScrollView() { return require(...) }`), so the first test in a file that renders one
// pays for loading (and, on a cold cache, Babel-transforming) that component's whole module graph
// inside its own 5 s per-test timeout — Scan.test's first ScanProcessing test (ScrollView +
// ActivityIndicator) and TransactionDetail.test's first test measured 3.5–4.5 s on an idle machine and
// timed out under load. Touching the getters here moves that one-off cost to file setup, which has no
// per-test timeout, so a test's time is its own work again. The list is every lazily exported
// component the app imports (grep "from 'react-native'" in src/ and app/).
import * as RN from 'react-native';

void [RN.View, RN.Text, RN.ScrollView, RN.TextInput, RN.Pressable, RN.ActivityIndicator, RN.KeyboardAvoidingView, RN.Animated, RN.Keyboard];
