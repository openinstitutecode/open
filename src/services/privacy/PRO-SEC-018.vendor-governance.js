import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { j, ms, pj, uuid } from '../../kernel/util.js';

const ROLES = ['processor', 'subprocessor', 'hosting', 'tool'];
const REVIEW_DAYS = 365;
const mine = (principal) => (principal.inst);

export default defineService(
  { code: 'PRO-SEC-018', key: 'vendorGovernance', name: 'Vendor Governance', status: 'built' },
  (ctx) => ({
    need(principal) { if (!ctx.svc.rbac.hasPermission(principal, 'vendor.manage')) throw forbidden('vendor.manage required'); },
    /** Registers a third party. A subprocessor must hang under an active processor; hosting outside Kenya needs a named transfer safeguard and a DPA reference. */
    async register(principal, v) {
      this.need(principal);
      for (const k of ['name', 'purpose', 'hostingCountry']) if (typeof v[k] !== 'string' || !v[k].trim()) throw badRequest(`${k} required`);
      if (!ROLES.includes(v.role)) throw badRequest(`role must be one of ${ROLES.join(', ')}`);
      if (!Array.isArray(v.dataCategories) || !v.dataCategories.length) throw badRequest('dataCategories[] required (e.g. ["video","audio","identity_images"])');
      const country = v.hostingCountry.trim().toUpperCase();
      if (country !== 'KE' && !(v.transferMechanism && String(v.transferMechanism).trim().length >= 5)) throw badRequest('Hosting outside Kenya needs transferMechanism (the safeguard relied on)', null, 'transfer_safeguard_required');
      if (v.role !== 'tool' && !(v.dpaRef && String(v.dpaRef).trim().length >= 3)) throw badRequest('A processor/subprocessor/hosting vendor needs a data-processing agreement reference (dpaRef)', null, 'dpa_required');
      if (v.role === 'subprocessor') {
        const parent = (await ctx.db.query('SELECT * FROM vendors WHERE id=$1 AND institution_id=$2', [v.parentId, mine(principal)])).rows[0];
        if (!parent || parent.status !== 'active' || parent.role === 'subprocessor') throw badRequest('A subprocessor needs parentId of an active processor or hosting vendor', null, 'parent_required');
      }
      const dup = (await ctx.db.query('SELECT id FROM vendors WHERE institution_id=$1 AND name=$2', [mine(principal), v.name.trim()])).rows[0];
      if (dup) throw conflict('Vendor already registered', 'vendor_exists');
      const id = uuid(); const now = ctx.nowIso(); const due = new Date(ctx.clock.now() + REVIEW_DAYS * 86400000).toISOString();
      await ctx.db.query("INSERT INTO vendors (id, institution_id, name, role, parent_id, purpose, data_categories, hosting_country, transfer_mechanism, dpa_ref, status, review_due_at, created_by, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'active',$11,$12,$13,$13)",
        [id, mine(principal), v.name.trim(), v.role, v.parentId || null, v.purpose.trim(), j(v.dataCategories), country, v.transferMechanism || null, v.dpaRef || null, due, principal.userRef, now]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'vendor.register', targetType: 'vendor', targetId: id, details: { name: v.name, role: v.role, country } });
      return { id, reviewDueAt: due };
    },
    async review(principal, id, { outcome, note }) {
      this.need(principal);
      if (!['continue', 'under_review', 'terminate'].includes(outcome)) throw badRequest('outcome must be continue, under_review or terminate');
      const r = (await ctx.db.query('SELECT * FROM vendors WHERE id=$1 AND institution_id=$2', [id, mine(principal)])).rows[0];
      if (!r) throw notFound('vendor not found');
      const status = outcome === 'terminate' ? 'terminated' : outcome === 'under_review' ? 'under_review' : 'active';
      const due = new Date(ctx.clock.now() + REVIEW_DAYS * 86400000).toISOString();
      await ctx.db.query('UPDATE vendors SET status=$1, review_due_at=$2, updated_at=$3 WHERE id=$4', [status, outcome === 'continue' ? due : r.review_due_at, ctx.nowIso(), id]);
      if (outcome === 'terminate') await ctx.db.query("UPDATE vendors SET status='under_review', updated_at=$1 WHERE parent_id=$2 AND status='active'", [ctx.nowIso(), id]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'vendor.review', targetType: 'vendor', targetId: id, details: { outcome, note: String(note || '').slice(0, 300) } });
      return { status };
    },
    /** The register an auditor or the Data Protection Commissioner would ask for, with the gaps already marked. */
    async report(principal) {
      this.need(principal);
      const rows = (await ctx.db.query('SELECT * FROM vendors WHERE institution_id=$1 ORDER BY name', [mine(principal)])).rows;
      const now = ctx.clock.now();
      const items = rows.map((r) => ({ id: r.id, name: r.name, role: r.role, parentId: r.parent_id, purpose: r.purpose, dataCategories: pj(r.data_categories, []), hostingCountry: r.hosting_country, crossBorder: r.hosting_country !== 'KE', transferMechanism: r.transfer_mechanism, dpaRef: r.dpa_ref, status: r.status, reviewDueAt: ms(r.review_due_at), overdue: r.status !== 'terminated' && ms(r.review_due_at) < now }));
      const active = items.filter((i) => i.status !== 'terminated');
      return { vendors: items, summary: { total: items.length, active: active.length, crossBorder: active.filter((i) => i.crossBorder).length, overdueReviews: active.filter((i) => i.overdue).length, subprocessors: active.filter((i) => i.role === 'subprocessor').length },
        gaps: active.flatMap((i) => [i.overdue && `${i.name}: review overdue`, i.crossBorder && !i.transferMechanism && `${i.name}: cross-border without safeguard`, i.role !== 'tool' && !i.dpaRef && `${i.name}: no DPA reference`].filter(Boolean)) };
    },
    /** Does the register cover what the deployed configuration actually uses? External media provider and webhook target must be listed. */
    async coverageCheck(principal) {
      this.need(principal);
      const names = (await ctx.db.query("SELECT name FROM vendors WHERE institution_id=$1 AND status <> 'terminated'", [mine(principal)])).rows.map((r) => r.name.toLowerCase());
      const missing = [];
      if (ctx.config.media?.provider === 'external' && !names.some((n) => /video|media|livekit|mediasoup|twilio/.test(n))) missing.push('external video provider');
      if (ctx.config.webhook?.url && !names.some((n) => /portal|lms|measur/.test(n))) missing.push('portal/LMS webhook receiver');
      return { ok: missing.length === 0, missing };
    },
  }),
);
