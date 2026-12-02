import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { iso, pj } from '../../kernel/util.js';

/** Approved purposes: who may receive them, whether they are essential to running the exam (usable without extra consent), and default channels. */
export const PURPOSES = {
  submission_receipt: { kinds: ['candidate'], essential: true, channels: ['email', 'sms'] },
  technical_notice: { kinds: ['candidate'], essential: true, channels: ['email', 'sms'] },
  appeal_status: { kinds: ['candidate'], essential: true, channels: ['email', 'sms'] },
  exam_reminder: { kinds: ['candidate'], essential: false, channels: ['email', 'sms'] },
  staff_assignment: { kinds: ['staff'], essential: true, channels: ['email', 'sms'] },
  security_alert: { kinds: ['ops'], essential: true, critical: true, channels: ['ops'] },
  ops_alert: { kinds: ['ops'], essential: true, critical: true, channels: ['ops'] },
};

const DEFAULTS = [
  ['submission_received', 'submission_receipt', { en: ['Your exam answers were received', 'Your answers for exam {{examId}} were received. Receipt code: {{receipt}}. Keep it as proof of submission.'], sw: ['Majibu yako yamepokelewa', 'Majibu yako ya mtihani {{examId}} yamepokelewa. Msimbo wa risiti: {{receipt}}. Uuhifadhi kama uthibitisho wa kuwasilisha.'] }],
  ['technical_interruption', 'technical_notice', { en: ['Technical interruption to your exam', 'Your exam session was interrupted by a technical problem. Your answers are saved and the clock is running. Reconnect to continue. Reference: {{reference}}.'], sw: ['Hitilafu ya kiufundi katika mtihani wako', 'Kikao chako cha mtihani kimekatizwa na tatizo la kiufundi. Majibu yako yamehifadhiwa na saa inaendelea. Unganisha tena ili uendelee. Kumbukumbu: {{reference}}.'] }],
  ['appeal_status_update', 'appeal_status', { en: ['Update on your appeal', 'Your appeal {{reference}} is now: {{status}}. You can follow it in the candidate portal.'], sw: ['Taarifa kuhusu rufaa yako', 'Rufaa yako {{reference}} sasa iko: {{status}}. Unaweza kuifuatilia kwenye tovuti ya mtahiniwa.'] }],
  ['exam_reminder', 'exam_reminder', { en: ['Exam reminder', 'Reminder: exam {{examId}} starts at {{startsAtText}}. Complete the equipment check beforehand.'], sw: ['Ukumbusho wa mtihani', 'Ukumbusho: mtihani {{examId}} unaanza {{startsAtText}}. Kamilisha ukaguzi wa vifaa kabla.'] }],
  ['invigilator_assigned', 'staff_assignment', { en: ['New invigilation assignment', 'You were assigned {{count}} session(s) for exam {{examId}} by {{assignedBy}}. Open the invigilator console to begin. No candidate details are included in this message.'] }],
  ['security_alert', 'security_alert', { en: ['[MEASUR proctoring] Security alert: {{kind}}', 'Security alert {{kind}} ({{reference}}). Review the security events dashboard.'] }],
  ['ops_job_dead', 'ops_alert', { en: ['[MEASUR proctoring] Job moved to dead-letter queue', 'Job {{jobId}} ({{jobType}}) exhausted its retries after {{attempts}} attempts. Inspect it in the job console.'] }],
];

export default defineService(
  { code: 'PRO-B5-NOT-001', key: 'b5NotifTemplates', name: 'Notification Template Registry', status: 'built' },
  (ctx) => ({
    PURPOSES,
    async get(code, locale = 'en', version) {
      const q = version ? ['SELECT * FROM b5_notification_templates WHERE code=$1 AND locale=$2 AND version=$3', [code, locale, version]] : ["SELECT * FROM b5_notification_templates WHERE code=$1 AND locale=$2 AND status='active' ORDER BY version DESC LIMIT 1", [code, locale]];
      const r = (await ctx.db.query(...q)).rows[0]; if (!r) throw notFound(`no ${locale} template ${code}`); return { code: r.code, version: Number(r.version), locale: r.locale, purpose: r.purpose, subject: r.subject, body: r.body, channels: pj(r.channels, []) };
    },
    async list() { return (await ctx.db.query("SELECT code, locale, MAX(version) AS latest, purpose FROM b5_notification_templates WHERE status='active' GROUP BY code, locale, purpose ORDER BY code, locale")).rows.map((r) => ({ code: r.code, locale: r.locale, latestVersion: Number(r.latest), purpose: r.purpose })); },
    validate({ code, purpose, subject, body }) {
      if (!/^[a-z0-9_]{3,60}$/.test(String(code))) throw badRequest('template code must be 3-60 characters of a-z 0-9 _'); if (!PURPOSES[purpose]) throw badRequest(`purpose must be one of ${Object.keys(PURPOSES).join(', ')}`);
      if (!subject || subject.length > 200 || !body || body.length > 2000) throw badRequest('subject (max 200) and body (max 2000) are required');
    },
    /** Seeds the approved default templates once (administrators publish new versions afterwards). */
    async ensureDefaults() {
      for (const [code, purpose, byLocale] of DEFAULTS) for (const [locale, [subject, body]] of Object.entries(byLocale)) {
        const ex = (await ctx.db.query('SELECT 1 AS x FROM b5_notification_templates WHERE code=$1 AND locale=$2', [code, locale])).rows[0];
        if (!ex) await ctx.db.query("INSERT INTO b5_notification_templates (code,version,locale,purpose,subject,body,channels,status,created_by,created_at) VALUES ($1,1,$2,$3,$4,$5,$6,'active','system',$7)", [code, locale, purpose, subject, body, JSON.stringify(PURPOSES[purpose].channels), iso(ctx.clock.now())]);
      }
    },
  }),
);
