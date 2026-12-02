import { defineService } from '../../kernel/define.js';
import { registerHandler } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-017', key: 'b5JobNotificationRetry', name: 'Notification Retry Jobs', status: 'built' },
  (ctx) => {
    registerHandler(ctx, { type: 'notification.retry', priority: 3, sessionCritical: true, timeoutMs: 60000, expectedMs: 15000, maxAttempts: 5, concurrency: 1,
      fn: async () => ctx.svc.b5NotifRetry.sweep() });
    return { type: 'notification.retry' };
  },
);
