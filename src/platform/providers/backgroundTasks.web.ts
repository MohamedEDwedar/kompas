import type { BackgroundTasks } from '../types';

const none = { registered: false, available: false };
export const backgroundTasks: BackgroundTasks = {
  define: () => {},
  register: async () => none,
  unregister: async () => {},
  status: async () => none,
};
