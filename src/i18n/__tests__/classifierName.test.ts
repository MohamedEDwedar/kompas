import { classifierName } from '@/integrations/classifier';

// Settings → AI names the classifier from config/classifier.json `displayName`.
test('the configured classifier name is the prototype\'s', () => {
  expect(classifierName()).toBe('TypeSafe Jev');
});
