afterEach(() => { jest.dontMock('react-native'); jest.dontMock('../../../config/platform.json'); });

test('capabilities follow the runtime and config can switch one off', () => {
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default } }));
    jest.doMock('../../../config/platform.json', () => ({ capabilities: { backgroundSync: false } }));
    const { capabilities, runtime } = require('../capabilities');
    expect(runtime.isWeb).toBe(false);
    expect(capabilities).toMatchObject({ backup: true, camera: true, webViewLogin: true, backgroundSync: false });
  });
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.web ?? o.default } }));
    const { capabilities } = require('../capabilities');
    expect(capabilities).toMatchObject({ backup: false, camera: false, webViewLogin: false, backgroundSync: false, localNotifications: false });
  });
});

test('config can never switch a capability on that the platform lacks', () => {
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios ?? o.default } }));
    jest.doMock('../../../config/platform.json', () => ({ capabilities: { batteryExemption: true } }));
    const { capabilities } = require('../capabilities');
    expect(capabilities.batteryExemption).toBe(false);
  });
});
