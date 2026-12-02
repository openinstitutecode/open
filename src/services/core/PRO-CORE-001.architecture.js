import { defineService } from '../../kernel/define.js';

/** The integration surfaces named by the master prompt, each mapped to the services that implement it. */
const INTERFACES = {
  lms: ['PRO-INTG-002', 'PRO-INTG-003', 'PRO-INTG-004', 'PRO-INTG-010', 'PRO-ID-001'],
  exam_engine: ['PRO-SES-004', 'PRO-SES-005', 'PRO-SES-006', 'PRO-SES-012', 'PRO-SES-013'],
  identity_verification: ['PRO-ID-002', 'PRO-ID-004', 'PRO-ID-006', 'PRO-ID-007', 'PRO-ID-009', 'PRO-ID-010', 'PRO-ID-011'],
  evidence_storage: ['PRO-EVD-001', 'PRO-EVD-003', 'PRO-EVD-004', 'PRO-EVD-006', 'PRO-EVD-007', 'PRO-EVD-014'],
  invigilation_dashboard: ['PRO-LIVE-001', 'PRO-LIVE-002', 'PRO-LIVE-003', 'PRO-LIVE-007', 'PRO-LIVE-009', 'PRO-LIVE-015'],
};

export default defineService(
  { code: 'PRO-CORE-001', key: 'architecture', name: 'Proctoring Service Architecture', status: 'built' },
  (ctx) => ({
    /** Machine-readable map of the module: every service, its status, and which integration interface it belongs to. Served at GET /v1/admin/architecture. */
    describe() {
      const byCode = new Map(ctx.registry.map((s) => [s.code, s]));
      return {
        style: 'modular monolith: one deployable, one service per feature, a single event/audit pipeline, PostgreSQL, filesystem evidence store',
        services: ctx.registry.length,
        interfaces: Object.fromEntries(Object.entries(INTERFACES).map(([k, codes]) => [k, codes.map((c) => byCode.get(c)).filter(Boolean).map((s) => ({ code: s.code, key: s.key, name: s.name, status: s.status }))])),
        notYetBuilt: ['media gateway (PRO-INTG-013)', 'browser client', 'invigilator web UI', 'computer-vision detectors'],
      };
    },
  }),
);
