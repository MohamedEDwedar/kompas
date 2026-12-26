// Performance B: a sheet's code loads when it opens, not when the overlay host mounts.
test('the registry loads a sheet only when asked', () => {
  jest.isolateModules(() => {
    let loaded = false;
    jest.doMock('../Afford', () => { loaded = true; return { Afford: () => null }; });
    const { SHEETS } = require('../index');
    expect(loaded).toBe(false);
    expect(typeof SHEETS.afford!()).toBe('function');
    expect(loaded).toBe(true);
  });
});
