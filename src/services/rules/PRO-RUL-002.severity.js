import { defineService } from '../../kernel/define.js';
import { SEVERITIES } from '../../kernel/events.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-RUL-002', key: 'severity', name: 'Severity Levels', status: 'built' },
  () => ({
    levels: SEVERITIES,
    /** Catalogue default, overridable per exam through policy rules.severityOverrides. Invalid overrides are ignored. */
    resolve(session, type, defaultSeverity) {
      const settings = pj(session.policy_snapshot, {});
      const o = settings.rules?.severityOverrides?.[type];
      return SEVERITIES.includes(o) ? o : defaultSeverity;
    },
  }),
);
