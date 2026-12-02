import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { coverage, list, product, record } from './_runs.js';

export const STAGES = ['login', 'exam_entry', 'question_navigation', 'autosave', 'final_submission'];

export default defineService(
  { code: 'PRO-SEB-019', key: 'sebIntegrationTesting', name: 'Integration Testing', status: 'blackbox',
    limitations: 'The recorder and release-readiness calculation are tested: results per SEB version, operating system and stage (login, exam entry, question navigation, autosave, final submission), the required matrix, and which cells are still missing. NO Safe Exam Browser has been run against this system by this code or by the author of this batch; every cell starts as "not_run" and only a person who runs SEB on real devices can turn one green.' },
  (ctx) => ({
    stages: () => STAGES,
    async record(principal, { sebVersion, os, stage, result, notes = null }) {
      if (!STAGES.includes(stage)) throw badRequest(`stage must be one of ${STAGES.join(', ')}`);
      if (!/^\d+(\.\d+){1,3}$/.test(String(sebVersion))) throw badRequest('sebVersion must look like 3.5.1');
      return record(ctx, principal, 'seb_integration', { sebVersion, os, stage }, result, { notes: notes ? String(notes).slice(0, 500) : null });
    },
    async matrix(principal, { versions, oses }) {
      if (!Array.isArray(versions) || !versions.length || !Array.isArray(oses) || !oses.length) throw badRequest('versions[] and oses[] required');
      const runs = await list(ctx, principal, 'seb_integration');
      const required = product(product(versions.map((v) => ({ sebVersion: v })), oses.map((o) => ({ os: o }))), STAGES.map((s) => ({ stage: s })));
      const cov = coverage(runs, required, (s) => `${s.sebVersion}|${s.os}|${s.stage}`);
      return { ...cov, releaseReady: cov.complete };
    },
  }),
);
