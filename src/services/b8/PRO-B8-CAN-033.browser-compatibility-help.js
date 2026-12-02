import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-033', key: 'b8CanBrowserHelp', name: "Browser Compatibility Help", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** Which browsers work, built from the institution's own rules, with a verdict for the one the candidate is using now. Public. */
    async help(userAgent = '') {
      const rules = await ctx.svc.b8AdmDeviceRules.publicRules(); const table = rules.map((r) => ({ browser: r.browser, os: r.os, minVersion: Number(r.min_version), status: r.status, note: r.note }));
      const you = userAgent ? await ctx.svc.b8AdmDeviceRules.evaluate(String(userAgent).slice(0, 400)) : null; return { yourBrowser: you, supported: table.filter((t) => t.status === 'supported'), notRecommended: table.filter((t) => t.status === 'warn'), notAllowed: table.filter((t) => t.status === 'blocked'), tips: ['Use the latest version of Chrome, Edge or Firefox on a laptop or desktop.', 'Do not use a phone or tablet for the main exam device.', 'Turn off browser extensions that block cameras, scripts or pop-ups.'] };
    },
  }),
);
