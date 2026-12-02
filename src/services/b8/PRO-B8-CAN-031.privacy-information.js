import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-031', key: 'b8CanPrivacyInfo', name: "Privacy Information Page", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** Institution-level privacy information assembled from live configuration and the register of processors, so the page cannot go out of date with practice. Public: no sign-in needed. */
    async info(institutionId) {
      const vendors = await rows(ctx, "SELECT name,role,purpose,hosting_country,transfer_mechanism FROM vendors WHERE institution_id=$1 AND status='active' ORDER BY name", [institutionId]); const classes = await rows(ctx, 'SELECT kind,days FROM retention_classes ORDER BY days').catch(() => []);
      return { controller: ctx.config.institutionName || ctx.config.institutionId, contact: ctx.config.channels?.supportEmail || null, lawfulBasis: 'Your institution\'s duty to assess you fairly and keep exams honest (legitimate interest and public task). Where your institution relies on consent for any part, you are told in the notice you accept.', processors: vendors.map((v) => ({ name: v.name, role: v.role, purpose: v.purpose, country: v.hosting_country, transferSafeguard: v.transfer_mechanism })), retention: classes.map((c) => ({ kind: c.kind, days: Number(c.days) })), yourRights: ['Access', 'Correction', 'Deletion where the law allows', 'Objection', 'Human review of any automated flag', 'Complaint to the Office of the Data Protection Commissioner'], howToAsk: 'Ask your examinations office, or use the privacy request form.', automatedDecisions: 'No decision about you is made by software alone.' };
    },
  }),
);
