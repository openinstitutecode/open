import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';
import { auditAs, need } from './_util.js';

export default defineService(
  { code: 'PRO-B5-NOT-002', key: 'b5NotifVersions', name: 'Template Versioning', status: 'built' },
  (ctx) => ({
    /** Templates are immutable: an edit publishes version N+1 and retires N for NEW notifications, while every sent notification keeps the version it used. */
    async publish(principal, { code, locale = 'en', purpose, subject, body }) {
      need(ctx, principal, 'notifications.manage'); ctx.svc.b5NotifTemplates.validate({ code, purpose, subject, body });
      const cur = Number((await ctx.db.query('SELECT COALESCE(MAX(version),0) AS v FROM b5_notification_templates WHERE code=$1 AND locale=$2', [code, locale])).rows[0].v); const v = cur + 1;
      await ctx.db.tx(async () => {
        await ctx.db.query("UPDATE b5_notification_templates SET status='retired' WHERE code=$1 AND locale=$2", [code, locale]);
        await ctx.db.query("INSERT INTO b5_notification_templates (code,version,locale,purpose,subject,body,channels,status,created_by,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,'active',$8,$9)", [code, v, locale, purpose, subject, body, JSON.stringify(ctx.svc.b5NotifTemplates.PURPOSES[purpose].channels), principal.userRef, iso(ctx.clock.now())]);
      });
      await auditAs(ctx, principal, 'notification.template.publish', 'template', `${code}:${locale}`, { version: v });
      return { code, locale, version: v };
    },
    async history(code, locale = 'en') { return (await ctx.db.query('SELECT version, status, created_by, created_at FROM b5_notification_templates WHERE code=$1 AND locale=$2 ORDER BY version DESC', [code, locale])).rows; },
  }),
);
