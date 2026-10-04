import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import type { BackgroundStatus, BackgroundTasks } from '../types';

const TASK = 'kompas-background-sync';
const MIN_GAP_MIN = 180; // minutes, a minimum only (the OS decides)

async function status(): Promise<BackgroundStatus> {
  const [s, registered] = await Promise.all([BackgroundTask.getStatusAsync(), TaskManager.isTaskRegisteredAsync(TASK)]);
  return { registered, available: s === BackgroundTask.BackgroundTaskStatus.Available };
}

export const backgroundTasks: BackgroundTasks = {
  define(run) {
    TaskManager.defineTask(TASK, async () => (
      (await run()) === 'failed' ? BackgroundTask.BackgroundTaskResult.Failed : BackgroundTask.BackgroundTaskResult.Success
    ));
  },
  async register() {
    await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: MIN_GAP_MIN });
    return status();
  },
  async unregister() {
    if (await TaskManager.isTaskRegisteredAsync(TASK)) await BackgroundTask.unregisterTaskAsync(TASK);
  },
  status,
};
