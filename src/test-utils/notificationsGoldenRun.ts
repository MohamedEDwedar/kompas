// Through the Scheduler: it builds channel names and copy, the adapter receives strings.
export async function run(samples: readonly Record<string, unknown>[]) {
  const notifications = require('@/platform/registry').notifications();
  const { useSession } = require('@/state/session');
  const { channelSpecs, scheduleAll } = require('@/services/notifications/Scheduler');
  const lang = useSession.getState().lang;
  await notifications.ensureChannels(channelSpecs(lang));
  await scheduleAll(notifications, samples.map((s) => ({ ...s, fireAt: new Date('2026-10-05T07:00:00Z') })), lang);
}
