import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { iso, j, uuid } from '../../kernel/util.js';
import { clean, need } from './_util.js';

const CATS = ['technical', 'operational', 'security', 'privacy', 'compliance'];
export const level = (score) => (score >= 15 ? 'critical' : score >= 10 ? 'high' : score >= 5 ? 'medium' : 'low');

export default defineService(
  { code: 'PRO-B6-OPS-010', key: 'b6RiskRegister', name: 'Residual Risk Register', status: 'built' },
  (ctx) => {
    const hist = (riskId, change, actor) => ctx.db.query('INSERT INTO b6_risk_history (id,risk_id,change,actor,at) VALUES ($1,$2,$3,$4,$5)', [uuid(), riskId, j(change), actor, iso(ctx.clock.now())]);
    return {
      async add(principal, { title, category, likelihood, impact, owner, mitigation = null, reviewDays = 90 }) {
        need(ctx, principal, 'risk.manage'); if (!title || !CATS.includes(category)) throw badRequest(`title and category (${CATS.join(', ')}) are required`); for (const [k, v] of [['likelihood', likelihood], ['impact', impact]]) if (!Number.isInteger(v) || v < 1 || v > 5) throw badRequest(`${k} must be an integer 1-5`); if (!owner) throw badRequest('every risk needs an owner');
        const id = uuid(); const now = ctx.clock.now(); const score = likelihood * impact; await ctx.db.query("INSERT INTO b6_risks (id,title,category,likelihood,impact,score,owner,status,mitigation,review_due_at,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,'open',$8,$9,$10,$10)", [id, clean(title, 160), category, likelihood, impact, score, clean(owner, 80), mitigation ? clean(mitigation, 400) : null, iso(now + Math.min(Math.max(7, reviewDays), 365) * 86400000), iso(now)]); await hist(id, { created: true, score }, principal.userRef); return { id, score, level: level(score) };
      },
      async update(principal, id, { status, likelihood, impact, mitigation }) {
        need(ctx, principal, 'risk.manage'); const r = (await ctx.db.query('SELECT * FROM b6_risks WHERE id=$1', [id])).rows[0]; if (!r) throw notFound('risk not found'); const l = likelihood ?? r.likelihood, i = impact ?? r.impact; if (![l, i].every((v) => Number.isInteger(v) && v >= 1 && v <= 5)) throw badRequest('likelihood and impact must be 1-5');
        if (status && !['open', 'mitigating', 'accepted', 'closed'].includes(status)) throw badRequest('invalid status'); if (status === 'accepted') { if (r.owner === principal.userRef) throw forbidden('the risk owner cannot accept their own risk', 'self_acceptance'); if (l * i >= 15) throw conflict('critical risks cannot be accepted; mitigate or escalate', 'critical_not_acceptable'); }
        if (status === 'closed' && !(mitigation || r.mitigation)) throw conflict('record the mitigation that closes the risk', 'no_mitigation'); const now = ctx.clock.now();
        await ctx.db.query('UPDATE b6_risks SET status=COALESCE($1,status), likelihood=$2, impact=$3, score=$4, mitigation=COALESCE($5,mitigation), accepted_by=CASE WHEN $1=\'accepted\' THEN $6 ELSE accepted_by END, updated_at=$7 WHERE id=$8', [status || null, l, i, l * i, mitigation ? clean(mitigation, 400) : null, principal.userRef, iso(now), id]); await hist(id, { status, likelihood: l, impact: i, mitigation: !!mitigation }, principal.userRef); return { id, score: l * i, level: level(l * i) };
      },
      async list({ status, minScore = 0 } = {}) { const rows = (await ctx.db.query(status ? 'SELECT * FROM b6_risks WHERE status=$1 ORDER BY score DESC' : "SELECT * FROM b6_risks WHERE status <> 'closed' ORDER BY score DESC", status ? [status] : [])).rows; return rows.filter((r) => r.score >= minScore).map((r) => ({ ...r, level: level(r.score), overdueReview: Date.parse(r.review_due_at) < ctx.clock.now() })); },
      async history(id) { return (await ctx.db.query('SELECT change, actor, at FROM b6_risk_history WHERE risk_id=$1 ORDER BY at', [id])).rows; },
      async summary() { const rows = await this.list(); return { open: rows.length, byLevel: rows.reduce((o, r) => ({ ...o, [r.level]: (o[r.level] || 0) + 1 }), {}), overdueReviews: rows.filter((r) => r.overdueReview).map((r) => r.id), accepted: rows.filter((r) => r.status === 'accepted').length }; },
    };
  },
);
