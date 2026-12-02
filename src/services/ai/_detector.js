import { badRequest } from '../../kernel/errors.js';
import { j, ms, pj, uuid } from '../../kernel/util.js';

/** Common intake for every detector: provenance is mandatory, the policy must accept indicators, and every sample is stored with its model. */
export async function intake(ctx, session, detector, { modelRef, confidence, value, audio = false }) {
  const settings = pj(session.policy_snapshot);
  if (!settings.ai.acceptClientIndicators) return { accepted: false, reason: 'client_indicators_not_accepted' };
  if (audio) { const ex = await ctx.svc.audioExceptions.status(session.id); if (ex.exempt || settings.microphone.mode === 'off') return { accepted: false, reason: 'audio_not_monitored' }; }
  if (confidence !== undefined && (!Number.isFinite(confidence) || confidence < 0 || confidence > 1)) throw badRequest('confidence must be between 0 and 1');
  const mr = ctx.svc.modelProvenance.validate(modelRef);
  // PRO-B9-AIM-002: the model must be the one pinned for this workflow; the stored sample carries the pinned version, not the device's claim
  const pin = ctx.svc.b9ModelPinEnforcement ? await ctx.svc.b9ModelPinEnforcement.enforce(session, detector, mr) : { ok: true, stamped: mr };
  if (!pin.ok) return { accepted: false, reason: 'model_not_pinned', detail: pin.reason };
  await store(ctx, session.id, detector, value, confidence ?? null, pin.stamped);
  return { accepted: true, modelRef: pin.stamped, pinned: !!pin.pinned, meetsThreshold: confidence === undefined ? true : ctx.svc.modelProvenance.meetsThreshold(session, confidence) };
}
export async function store(ctx, sessionId, detector, value, confidence = null, modelRef = null) {
  const id = uuid();
  await ctx.db.query('INSERT INTO ai_samples (id, session_id, detector, value, confidence, model_ref, at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, sessionId, detector, j(value), confidence, modelRef ? j(modelRef) : null, ctx.nowIso()]);
  return id;
}
export async function recent(ctx, sessionId, detector, { limit = 20, sinceMs = 0 } = {}) {
  const rows = (await ctx.db.query('SELECT value, confidence, at FROM ai_samples WHERE session_id=$1 AND detector=$2 AND at >= $3 ORDER BY at DESC, id DESC LIMIT $4', [sessionId, detector, new Date(sinceMs).toISOString(), limit])).rows;
  return rows.map((r) => ({ ...pj(r.value, {}), confidence: r.confidence, at: ms(r.at) })).reverse();
}
export const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
