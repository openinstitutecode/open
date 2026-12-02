import { defineService } from '../../kernel/define.js';
import { clone } from '../../kernel/util.js';

const VIEWS = ['desk', 'side', 'workspace'];

export default defineService(
  { code: 'PRO-2CAM-014', key: 'cameraRoles', name: 'Camera Role Configuration', status: 'built' },
  () => ({
    /** mandatory = mode required; optional = mode optional; restricted = enabled only for the listed examinations; off. */
    roleOf(settings, examId) {
      const s = settings.secondaryCamera; const list = s.restrictedToExams || [];
      if (s.mode === 'off') return { role: 'off', allowed: false };
      if (list.length && !list.includes(examId)) return { role: 'restricted', allowed: false, reason: 'not_in_restricted_list' };
      return { role: s.mode === 'required' ? 'mandatory' : list.length ? 'restricted' : 'optional', allowed: true, view: s.view };
    },
    /** Applied when the policy snapshot is built: an exam outside the restricted list gets the second camera switched off. */
    apply(settings, examId) {
      const r = this.roleOf(settings, examId);
      if (r.role !== 'restricted' || r.allowed) return { settings, restricted: false };
      const out = clone(settings); out.secondaryCamera.mode = 'off'; out.secondaryCamera.requireOwnershipConfirmation = false; out.secondaryCamera.requirePlacementPreview = false;
      return { settings: out, restricted: true };
    },
    validate(settings) {
      const s = settings.secondaryCamera || {}; const out = [];
      if (s.restrictedToExams !== undefined && (!Array.isArray(s.restrictedToExams) || s.restrictedToExams.length > 200 || s.restrictedToExams.some((e) => typeof e !== 'string' || !e))) out.push({ severity: 'error', path: 'secondaryCamera.restrictedToExams', message: 'restrictedToExams must be a list of up to 200 examination ids' });
      if (s.view !== undefined && !VIEWS.includes(s.view)) out.push({ severity: 'error', path: 'secondaryCamera.view', message: `view must be one of ${VIEWS.join(', ')}; wider views of a room are not permitted` });
      return out;
    },
    describe(settings, examId) { const r = this.roleOf(settings, examId); return { ...r, approvedArea: settings.secondaryCamera.approvedArea || null }; },
  }),
);
