import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';

/** Controls drawn from the principles, rights and duties in Kenya's Data Protection Act, 2019 (see the Act and the ODPC guidance; section numbers are for orientation and must be checked by counsel). */
const CONTROLS = [
  { id: 'principles', ref: 'Principles of data protection (s.25)', needs: ['minimisation', 'purpose', 'retention'] },
  { id: 'rights', ref: 'Rights of a data subject (s.26): to be informed, access, object, correct, delete', needs: ['notice', 'requests'] },
  { id: 'dpia', ref: 'Data protection impact assessment (s.31)', needs: ['pia'] },
  { id: 'by_design', ref: 'Data protection by design and by default (s.41)', needs: ['defaults'] },
  { id: 'security', ref: 'Security safeguards (s.41(3) / regulations)', needs: ['encryption', 'access', 'audit'] },
  { id: 'breach', ref: 'Notification of a breach (s.43; 72 hours)', needs: ['breach'] },
];

export default defineService(
  { code: 'PRO-SEC-017', key: 'kenyaDpa', name: 'Kenya Data Protection Alignment', status: 'built',
    limitations: 'Maps Kenya Data Protection Act duties to the controls that exist and whether they are switched on (self-assessment, GET /v1/privacy/kenya-dpa). It is not legal advice or proof of compliance: have your DPO and counsel review it.', },
  (ctx) => ({
    async assess(principal) {
      if (!ctx.svc.rbac.hasPermission(principal, 'privacy.manage') && !ctx.svc.rbac.hasPermission(principal, 'audit.view')) throw forbidden('privacy.manage or audit.view required');
      const svc = ctx.svc;
      const has = (k) => !!svc[k];
      const checks = {
        minimisation: { ok: has('dataMinimization') && svc.privacyDefaults.baselineIsSafe(), detail: 'Optional collection is off by default and each channel needs a written justification' },
        purpose: { ok: has('purposeLimitation'), detail: 'Evidence use needs a coded, role-permitted purpose' },
        retention: { ok: has('retentionEnforcement') && ctx.config.jobs.enabled, detail: ctx.config.jobs.enabled ? 'Retention sweep job enabled' : 'Background jobs are disabled, so expired evidence is not deleted automatically' },
        notice: { ok: has('privacyNotice') && has('consents'), detail: 'Notice shown, versioned and hashed; acknowledgements stored' },
        requests: { ok: has('privacyRequests'), detail: 'Access, correction and erasure requests with due dates' },
        pia: { ok: ctx.config.requirePia && has('pia'), detail: ctx.config.requirePia ? 'Monitored exams are blocked without an approved assessment' : 'PROCTOR_REQUIRE_PIA=0: the assessment gate is OFF' },
        defaults: { ok: svc.privacyDefaults.baselineIsSafe(), detail: 'Baseline policy collects nothing optional' },
        encryption: { ok: Object.keys(ctx.config.keys).length >= 1, detail: 'Evidence is encrypted at rest with versioned keys' },
        access: { ok: has('rbac') && has('mfa'), detail: 'Role-based access with MFA for staff roles' },
        audit: { ok: has('auditLog'), detail: 'Tamper-evident audit of consequential actions' },
        breach: { ok: has('breachResponse'), detail: 'Breach register with a 72-hour notification deadline' },
      };
      const controls = CONTROLS.map((c) => { const miss = c.needs.filter((n) => !checks[n].ok); return { ...c, status: miss.length === 0 ? 'in_place' : miss.length === c.needs.length ? 'gap' : 'partial', evidence: c.needs.map((n) => ({ check: n, ...checks[n] })) }; });
      return { controls, summary: { in_place: controls.filter((c) => c.status === 'in_place').length, partial: controls.filter((c) => c.status === 'partial').length, gap: controls.filter((c) => c.status === 'gap').length }, notLegalAdvice: true, outsideSoftware: ['ODPC registration', 'lawful basis decision', 'processor contracts', 'cross-border transfer assessment', 'DPO appointment'] };
    },
  }),
);
