import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';
import { iso, j, pj, uuid } from '../../kernel/util.js';
import { auditAs, clean, need } from './_util.js';

const view = (r) => ({ id: r.id, name: r.name, version: r.version, artifactSha256: r.artifact_sha256, provenance: pj(r.provenance, {}), status: r.status, createdBy: r.created_by, createdAt: r.created_at });

export default defineService(
  { code: 'PRO-B5-AIM-001', key: 'b5ModelRegistry', name: 'Model Registry', status: 'built' },
  (ctx) => ({
    view,
    /** Identity (name+version), artifact hash and provenance (source, training-data reference, evaluation reference). A model starts 'registered' and cannot serve anything until approved (AIM-004). */
    async register(principal, { name, version, artifactSha256, provenance }) {
      need(ctx, principal, 'models.manage');
      if (!/^[a-z0-9][a-z0-9._-]{1,60}$/i.test(String(name)) || !/^[0-9A-Za-z._-]{1,30}$/.test(String(version))) throw badRequest('name and version are required (letters, digits . _ -)');
      if (!/^[0-9a-f]{64}$/.test(String(artifactSha256))) throw badRequest('artifactSha256 must be a 64-character hex SHA-256');
      if (!provenance || !provenance.source || !provenance.evaluationRef) throw badRequest('provenance.source and provenance.evaluationRef are required');
      const id = uuid();
      try { await ctx.db.query("INSERT INTO b5_models (id,name,version,artifact_sha256,provenance,status,created_by,created_at) VALUES ($1,$2,$3,$4,$5,'registered',$6,$7)", [id, name, version, artifactSha256, j({ source: clean(provenance.source, 200), trainingDataRef: clean(provenance.trainingDataRef, 200), evaluationRef: clean(provenance.evaluationRef, 200) }), principal.userRef, iso(ctx.clock.now())]); }
      catch (e) { if (ctx.db.isUniqueViolation(e)) throw conflict('that model name and version is already registered', 'duplicate_model'); throw e; }
      await auditAs(ctx, principal, 'model.register', 'model', id, { name, version }); return { id, status: 'registered' };
    },
    async get(id) { const r = (await ctx.db.query('SELECT * FROM b5_models WHERE id=$1', [id])).rows[0]; if (!r) throw notFound('model not found'); return view(r); },
    async list() { return (await ctx.db.query('SELECT * FROM b5_models ORDER BY created_at DESC, name')).rows.map(view); },
  }),
);
