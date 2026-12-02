import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

/** Standardised wording only: reduces accusatory or inconsistent free text during a live exam. */
export const TEMPLATES = {
  face_not_visible: { severity: 'low', text: 'Please make sure your face is clearly visible to the camera.' },
  camera_adjust: { severity: 'low', text: 'Please adjust your camera so your workspace is visible, as described in the instructions.' },
  stay_in_exam: { severity: 'low', text: 'Please keep the examination window in focus.' },
  quiet_please: { severity: 'low', text: 'Please keep the room quiet during the examination.' },
  unauthorised_material: { severity: 'medium', text: 'Please remove any materials not permitted for this examination from your desk.' },
  check_connection: { severity: 'info', text: 'Your connection looks unstable. Please check your network; your answers are being saved.' },
  invigilator_will_contact: { severity: 'info', text: 'An invigilator will contact you shortly. Please wait.' },
  final_warning: { severity: 'high', text: 'This is a formal warning. Further breaches of the examination rules will be referred for review.' },
};

export default defineService(
  { code: 'PRO-LIVE-012', key: 'messaging', name: 'Candidate Messaging', status: 'built' },
  (ctx) => ({
    templates: () => Object.entries(TEMPLATES).map(([key, v]) => ({ key, ...v })),
    /** Sends a template (optionally with a short staff addition). Stored in warnings (RUL-004); candidate polls and acknowledges. */
    async send(principal, sessionId, { templateKey, addition = null }) {
      await ctx.svc.rbac.authorize(principal, 'session.message', { sessionId });
      const t = TEMPLATES[templateKey];
      if (!t) throw badRequest(`Unknown template "${templateKey}"`);
      if (addition && addition.length > 200) throw badRequest('addition is limited to 200 characters');
      const message = addition ? `${t.text} ${addition}` : t.text;
      const r = await ctx.svc.warnings.deliver(sessionId, { templateKey, message, severity: t.severity, sentBy: principal.userRef });
      return r;
    },
  }),
);
