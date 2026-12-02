import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-028', key: 'b8AdmModels', name: "AI Model Registry Interface", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async registry(p) {
      need(ctx, p, 'models.manage', 'admin.console'); const models = await rows(ctx, 'SELECT id,name,version,status,artifact_sha256,created_by,created_at FROM b5_models ORDER BY name, created_at DESC'); const pins = await rows(ctx, 'SELECT workflow,model_id,pinned_by,pinned_at FROM b5_model_pins'); const deps = await rows(ctx, 'SELECT workflow,model_id,previous_model_id,action,at FROM b5_model_deployments ORDER BY at DESC LIMIT 50'); const apps = await rows(ctx, 'SELECT model_id,decision,approved_by,at FROM b5_model_approvals ORDER BY at DESC');
      const pinned = new Set(pins.map((x) => x.model_id)); return { models: models.map((m) => { const a = apps.filter((x) => x.model_id === m.id)[0]; return { id: m.id, name: m.name, version: m.version, status: m.status, digestPresent: !!m.artifact_sha256 && /^[0-9a-f]{64}$/.test(m.artifact_sha256), pinnedFor: pins.filter((x) => x.model_id === m.id).map((x) => x.workflow), lastDecision: a ? { decision: a.decision, by: a.approved_by } : null, problems: [!m.artifact_sha256 && 'no artefact digest recorded', m.status === 'deployed' && !pinned.has(m.id) && 'deployed but not pinned to a workflow', m.status === 'deployed' && a && a.decision !== 'approved' && 'deployed without an approval'].filter(Boolean) }; }), pins, recentDeployments: deps };
    },
  }),
);
