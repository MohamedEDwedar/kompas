test('normalise applies resize then saves JPEG at quality 0.85', async () => {
  const calls: unknown[] = [];
  jest.doMock('expo-image-manipulator', () => ({
    SaveFormat: { JPEG: 'jpeg' },
    ImageManipulator: {
      manipulate: (uri: string) => {
        calls.push(['manipulate', uri]);
        return {
          resize: (r: unknown) => {
            calls.push(['resize', r]);
          },
          renderAsync: async () => ({
            saveAsync: async (o: unknown) => {
              calls.push(['save', o]);
              return { uri: 'file:///x.jpg', width: 1200, height: 1600 };
            },
          }),
        };
      },
    },
  }));
  const { manipulator } = require('../providers/manipulator');
  const out = await manipulator.normalise('file:///in.jpg', { resize: { height: 2000 }, quality: 0.85 });
  expect(calls).toEqual([['manipulate', 'file:///in.jpg'], ['resize', { height: 2000 }], ['save', { compress: 0.85, format: 'jpeg' }]]);
  expect(out).toEqual({ uri: 'file:///x.jpg', width: 1200, height: 1600 });
});

test('a null resize skips the resize call', async () => {
  jest.resetModules();
  const calls: unknown[] = [];
  jest.doMock('expo-image-manipulator', () => ({
    SaveFormat: { JPEG: 'jpeg' },
    ImageManipulator: {
      manipulate: () => ({
        resize: () => {
          calls.push('resize');
        },
        renderAsync: async () => ({ saveAsync: async () => ({ uri: 'u', width: 1, height: 2 }) }),
      }),
    },
  }));
  const { manipulator } = require('../providers/manipulator');
  await manipulator.normalise('file:///in.jpg', { resize: null, quality: 0.85 });
  expect(calls).toEqual([]);
});

test('the gallery asks for one image at full quality; a closed picker is null', async () => {
  jest.resetModules();
  const launch = jest
    .fn()
    .mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///g.jpg', width: 3, height: 4 }] })
    .mockResolvedValueOnce({ canceled: true, assets: [] });
  jest.doMock('expo-image-picker', () => ({ launchImageLibraryAsync: launch }));
  const { gallery } = require('../providers/gallery');
  expect(await gallery.pickFromGallery()).toEqual({ uri: 'file:///g.jpg', width: 3, height: 4 });
  expect(launch).toHaveBeenCalledWith({ mediaTypes: ['images'], quality: 1 });
  expect(await gallery.pickFromGallery()).toBeNull();
});
