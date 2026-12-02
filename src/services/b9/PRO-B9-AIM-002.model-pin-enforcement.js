import { defineService } from '../../kernel/define.js';
import { badRequest, notFound, conflict, need, rows, one, put, nowIso, audit, iso, ms, pj, DAY, HOUR } from './_b9.js';

export const DETECTORS = ['face_presence', 'face_count', 'head_pose', 'obstruction'];
const HEX64 = /^[0-9a-f]{64}$/i;
const RECORD_EVERY_MS = 60000;

export default defineService(
  { code: 'PRO-B9-AIM-002', key: 'b9ModelPinEnforcement', name: 'Model Version Pin Enforcement', status: 'built',
    limitations: 'Every model-backed sample (face presence, face count, head pose and the obstruction model) now passes this check before it is stored, and is stamped with the pinned model. The check compares the name, version and, when the device sends it, the file digest the device reports. A device that lies about its model name and version passes: the server cannot see inside a browser, so this proves what the device CLAIMED to run was the approved model, not what it actually ran. Tested with real pins and approvals through the API; no real vision model was involved.' },
  (ctx) => {
    const seen = new Map(); const mode = () => ctx.config.models?.pinMode ?? 'enforce'; const requirePin = () => !!ctx.config.models?.requirePin;
    const note = async (sessionId, workflow, allowed, modelId, reason) => { const k = `${sessionId}|${workflow}|${allowed}|${reason}`; const t = ctx.clock.now(); if (t - (seen.get(k) || 0) < RECORD_EVERY_MS) return; seen.set(k, t); if (seen.size > 5000) seen.clear(); await put(ctx, 'b8_model_pin_checks', { workflow, model_id: modelId || null, allowed: allowed ? 1 : 0, reason, at: nowIso(ctx) }).catch(() => {}); };
    const excepted = async (workflow) => one(ctx, 'SELECT id,reason,expires_at FROM b9_model_pin_exceptions WHERE workflow=$1 AND revoked_at IS NULL AND expires_at>$2 ORDER BY expires_at DESC', [workflow, nowIso(ctx)]);
    return {
      workflowFor: (detector) => `detector.${detector}`,
      /** The gate every detector sample passes. Returns ok, the reason when not ok, and the model reference to store (stamped with what the pin says). */
      async enforce(session, detector, mr) {
        const workflow = `detector.${detector}`; const m = mode(); if (m === 'off') return { ok: true, mode: 'off', stamped: { ...mr, pinned: false } };
        const pin = await ctx.svc.b5ModelPins.resolve(workflow);
        if (!pin) {
          const ex = await excepted(workflow);
          if (ex) { await note(session.id, workflow, true, null, 'unpinned_exception'); return { ok: true, mode: m, pinned: false, excepted: true, stamped: { ...mr, pinned: false, exception: ex.id } }; }
          if (requirePin()) { await note(session.id, workflow, false, null, 'no_pin'); if (m === 'enforce') return { ok: false, mode: m, reason: `No model is pinned for ${workflow}, and this deployment requires one`, stamped: null }; }
          await note(session.id, workflow, true, null, 'no_pin_not_required'); return { ok: true, mode: m, pinned: false, stamped: { ...mr, pinned: false } };
        }
        let reason = null;
        if (mr.name !== pin.name || mr.version !== pin.version) reason = `Pinned model is ${pin.name} ${pin.version}, not ${mr.name} ${mr.version}`;
        else if (pin.artifactSha256 && mr.artifactSha256 && mr.artifactSha256.toLowerCase() !== String(pin.artifactSha256).toLowerCase()) reason = 'The model file digest does not match the approved one';
        else if (pin.artifactSha256 && !mr.artifactSha256 && requirePin()) reason = 'The device did not report the digest of its model file';
        await note(session.id, workflow, !reason, reason ? null : pin.modelId, reason ? (reason.startsWith('Pinned') ? 'version_mismatch' : reason.includes('digest of') ? 'digest_missing' : 'digest_mismatch') : 'pinned_match');
        if (reason && m === 'enforce') return { ok: false, mode: m, reason, pinned: true, stamped: null };
        return { ok: true, mode: m, pinned: true, warning: reason || undefined, stamped: { name: pin.name, version: pin.version, threshold: mr.threshold ?? null, pinned: true, modelId: pin.modelId, pinnedAt: pin.pinnedAt, ...(pin.artifactSha256 ? { artifactSha256: pin.artifactSha256 } : {}), ...(reason ? { reported: { name: mr.name, version: mr.version }, mismatch: true } : {}) } };
      },
      /** A time-limited, reasoned permission to run a workflow with no pin (a rollout in progress). Recorded and audited; never open-ended. */
      async grantException(p, { detector, reason, hours = 24 }) {
        need(ctx, p, 'models.manage'); if (!DETECTORS.includes(detector)) throw badRequest(`detector must be one of ${DETECTORS.join(', ')}`, null, 'bad_detector'); const r = String(reason || '').trim(); if (r.length < 15) throw badRequest('Give a reason of at least 15 characters', null, 'reason_required'); const h = Number(hours); if (!Number.isFinite(h) || h < 1 || h > 168) throw badRequest('hours must be 1 to 168', null, 'bad_hours');
        const workflow = `detector.${detector}`; if (await ctx.svc.b5ModelPins.resolve(workflow)) throw conflict('That workflow already has a pin; an exception is not needed', 'already_pinned');
        const id = await put(ctx, 'b9_model_pin_exceptions', { workflow, reason: r, granted_by: p.userRef, granted_at: nowIso(ctx), expires_at: iso(ctx.clock.now() + h * HOUR) }); await audit(ctx, p, 'model_pin.exception_granted', 'model_workflow', workflow, { id, hours: h }); return { id, workflow, expiresAt: iso(ctx.clock.now() + h * HOUR) };
      },
      async revokeException(p, id) { need(ctx, p, 'models.manage'); const r = await ctx.db.query('UPDATE b9_model_pin_exceptions SET revoked_at=$1, revoked_by=$2 WHERE id=$3 AND revoked_at IS NULL', [nowIso(ctx), p.userRef, id]); if (!r.rowCount) throw notFound('No active exception with that id'); await audit(ctx, p, 'model_pin.exception_revoked', 'model_exception', id, {}); return { id, revoked: true }; },
      async exceptions(p) { need(ctx, p, 'models.manage', 'admin.console'); return { items: await rows(ctx, 'SELECT id,workflow,reason,granted_by,granted_at,expires_at,revoked_at FROM b9_model_pin_exceptions ORDER BY granted_at DESC LIMIT 100') }; },
      /** For each model-backed detector: is it pinned, is the gate on, and over the last days how many samples were stamped, mismatched or unstamped. */
      async coverage(p, { days = 7 } = {}) {
        need(ctx, p, 'models.manage', 'admin.console'); const d = Math.min(90, Math.max(1, Number(days) || 7)); const since = iso(ctx.clock.now() - d * DAY); const out = [];
        for (const detector of DETECTORS) { const workflow = `detector.${detector}`; const pin = await ctx.svc.b5ModelPins.resolve(workflow); const samples = await rows(ctx, "SELECT model_ref FROM ai_samples WHERE detector=$1 AND at>=$2 AND model_ref IS NOT NULL", [detector, since]); let stamped = 0, unstamped = 0, mismatched = 0; for (const s of samples) { const r = pj(s.model_ref, {}); if (r.mismatch) mismatched++; if (r.pinned) stamped++; else unstamped++; }
          const checks = await rows(ctx, 'SELECT allowed,reason FROM b8_model_pin_checks WHERE workflow=$1 AND at>=$2', [workflow, since]); const refused = checks.filter((c) => !Number(c.allowed)).length; out.push({ detector, workflow, pinned: pin ? { name: pin.name, version: pin.version, since: pin.pinnedAt } : null, exception: !!(await excepted(workflow)), samples: samples.length, stamped, unstamped, mismatched, checksRecorded: checks.length, refused }); }
        return { mode: mode(), requirePin: requirePin(), days: d, detectors: out, gaps: out.filter((x) => !x.pinned && !x.exception).map((x) => x.detector) };
      },
    };
  },
);
