// Jest (setupFilesAfterEnv): no debounced notification reschedule outlives its test.
import { cancelReschedule } from '@/services/notifications/rescheduleTimer';

afterEach(() => cancelReschedule());
