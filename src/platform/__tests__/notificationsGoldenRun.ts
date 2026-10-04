// Old path: the adapter itself builds channel names and copy.
export async function run(samples: readonly Record<string, unknown>[]) {
  const { notifications } = require('../notifications');
  await notifications.ensureChannels();
  for (const s of samples) await notifications.schedule({ ...s, fireAt: new Date('2026-10-05T07:00:00Z') });
}
