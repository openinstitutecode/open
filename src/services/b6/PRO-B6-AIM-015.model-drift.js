import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';
import { iso, j, pj, uuid } from '../../kernel/util.js';
import { auditAs, need } from './_util.js';

/** A model is identified by name@version as the client reports it in modelRef. */
export const modelId = (ref) => (ref && typeof ref === 'object' ? (ref.version ? `${ref.name}@${ref.version}` : String(ref.name || '')) : String(ref || ''));
export const BINS = 10; export const THRESHOLDS = { watch: 0.1, drifted: 0.25 };

export default defineService(
  { code: 'PRO-B6-AIM-015', key: 'b6ModelDrift', name: 'Model Drift Monitoring', status: 'built' },
  (ctx) => ({
    histogram(values, bins = BINS) { const h = new Array(bins).fill(0); let n = 0; for (const v of values) { const x = Number(v); if (!Number.isFinite(x) || x < 0 || x > 1) continue; h[Math.min(bins - 1, Math.floor(x * bins))]++; n++; } return { bins: h, n }; },
    /** Population Stability Index between two histograms; empty bins are floored so a never-seen bin does not produce infinity. */
    psi(base, cur) { const bn = base.bins.reduce((a, b) => a + b, 0), cn = cur.bins.reduce((a, b) => a + b, 0); if (!bn || !cn) return null; let s = 0; for (let i = 0; i < base.bins.length; i++) { const p = Math.max(base.bins[i] / bn, 0.0001), q = Math.max(cur.bins[i] / cn, 0.0001); s += (q - p) * Math.log(q / p); } return Math.round(s * 10000) / 10000; },
    status(psi) { return psi === null ? null : psi >= THRESHOLDS.drifted ? 'drifted' : psi >= THRESHOLDS.watch ? 'watch' : 'stable'; },
    /** Baseline from a trusted period: model confidences recorded on events between two instants. */
    async setBaseline(principal, { model, feature = 'confidence', fromIso, toIso }) {
      need(ctx, principal, 'models.manage'); if (!model) throw badRequest('model required'); const vals = await this._values(model, feature, fromIso, toIso); if (vals.length < 50) throw badRequest('a baseline needs at least 50 observations', { found: vals.length });
      const h = this.histogram(vals); await ctx.db.query('DELETE FROM b6_drift_baselines WHERE model=$1 AND feature=$2', [model, feature]);
      await ctx.db.query('INSERT INTO b6_drift_baselines (model,feature,bins,n,created_by,created_at) VALUES ($1,$2,$3,$4,$5,$6)', [model, feature, j(h.bins), h.n, principal.userRef, iso(ctx.clock.now())]); await auditAs(ctx, principal, 'drift.baseline', 'model', model, { feature, n: h.n }); return { model, feature, n: h.n };
    },
    async _values(model, feature, fromIso, toIso) {
      if (feature !== 'confidence') throw badRequest('only the confidence feature is available from event history');
      const rows = (await ctx.db.query('SELECT confidence, model_ref FROM proctoring_events WHERE model_ref IS NOT NULL AND confidence IS NOT NULL AND occurred_at >= $1 AND occurred_at < $2 LIMIT 200000', [fromIso, toIso])).rows;
      return rows.filter((r) => modelId(pj(r.model_ref, r.model_ref)) === model).map((r) => Number(r.confidence));
    },
    async check({ model, feature = 'confidence', windowMs = 7 * 86400000, minObservations = 50 }) {
      const b = (await ctx.db.query('SELECT * FROM b6_drift_baselines WHERE model=$1 AND feature=$2', [model, feature])).rows[0]; if (!b) throw notFound('no baseline set for this model');
      const now = ctx.clock.now(); const vals = await this._values(model, feature, iso(now - windowMs), iso(now + 1)); if (vals.length < minObservations) return { model, feature, status: 'insufficient_data', n: vals.length, needed: minObservations };
      const cur = this.histogram(vals); const psi = this.psi({ bins: pj(b.bins, []) }, cur); const status = this.status(psi);
      await ctx.db.query('INSERT INTO b6_drift_checks (id,model,feature,psi,status,n,at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [uuid(), model, feature, psi, status, cur.n, iso(now)]);
      if (status === 'drifted') await ctx.svc.opsAlerts?.raise('model_drift', model, { psi, feature }).catch(() => {}); return { model, feature, psi, status, n: cur.n };
    },
    async history(model) { return (await ctx.db.query('SELECT psi, status, n, at FROM b6_drift_checks WHERE model=$1 ORDER BY at DESC LIMIT 100', [model])).rows; },
  }),
);
