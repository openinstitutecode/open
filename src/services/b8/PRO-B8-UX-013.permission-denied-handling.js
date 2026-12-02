import { defineService } from '../../kernel/define.js';
import { PERMISSIONS } from '../security/PRO-SEC-001.rbac.js';
import { badRequest } from '../../kernel/errors.js';

const STAFF = ['invigilator', 'supervisor', 'exam_officer', 'reviewer', 'support', 'registrar', 'admin'];
export default defineService(
  { code: 'PRO-B8-UX-013', key: 'b8UxDenied', name: 'Permission-Denied Handling', status: 'ui_untested', limitations: 'Guidance generation is tested through the API; the access-denied panel was not seen in a browser.' },
  () => ({
    /** What to tell someone who was refused. Staff are told which role grants the access and what to ask; candidates and unknown roles get a plain message that reveals nothing about internal roles. */
    explain(principal, permission) {
      if (!/^[a-z.]{3,60}$/.test(String(permission || ''))) throw badRequest('permission invalid'); const roles = principal?.roles || []; const staff = roles.some((r) => STAFF.includes(r));
      if (!staff) return { title: 'This page is not available to you', message: 'If you think this is a mistake, contact the examinations office.', detail: null };
      const grants = Object.entries(PERMISSIONS).filter(([, list]) => list.includes(permission) || list.includes(`${permission}.assigned`)).map(([r, list]) => ({ role: r, scope: list.includes(permission) ? 'all' : 'assigned only' }));
      const assignedOnly = roles.some((r) => (PERMISSIONS[r] || []).includes(`${permission}.assigned`));
      return { title: 'You do not have access to this', message: assignedOnly ? 'You can use this only on sessions assigned to you.' : grants.length ? `This needs one of these roles: ${grants.map((g) => g.role.replace('_', ' ')).join(', ')}.` : 'No role currently grants this.', detail: { permission, yourRoles: roles, rolesThatHaveIt: grants }, nextStep: assignedOnly ? 'Ask a supervisor to assign the session to you.' : 'Ask your administrator to review your role. Do not share another person\'s sign-in.' };
    },
  }),
);
