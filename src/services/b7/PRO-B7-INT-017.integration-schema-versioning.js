import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';
import { need, one, rows, nowIso } from './_util.js';
import { ms } from '../../kernel/util.js';

const PRIM = ['string', 'number', 'integer', 'boolean', 'object', 'array'];

export default defineService(
  { code: 'PRO-B7-INT-017', key: 'b7SchemaVersioning', name: 'Integration Schema Versioning', status: 'built' },
  (ctx) => ({
    /** Compares two simple schemas { fields: { name: { type, required } } }. Removing a field, changing its type, or making an optional field required breaks existing consumers; adding an optional field does not. */
    compare(oldSchema, newSchema) {
      const breaking = [], additive = [], o = oldSchema?.fields || {}, n = newSchema?.fields || {};
      for (const [k, f] of Object.entries(o)) { if (!(k in n)) { breaking.push({ field: k, change: 'removed' }); continue; } if (f.type !== n[k].type) breaking.push({ field: k, change: 'type_changed', from: f.type, to: n[k].type }); if (!f.required && n[k].required) breaking.push({ field: k, change: 'became_required' }); }
      for (const [k, f] of Object.entries(n)) if (!(k in o)) (f.required ? breaking : additive).push({ field: k, change: f.required ? 'new_required_field' : 'added_optional' }); return { compatible: breaking.length === 0, breaking, additive };
    },
    validateSchema(s) { if (!s || typeof s.fields !== 'object') throw badRequest('schema must be { fields: { name: { type, required } } }'); for (const [k, f] of Object.entries(s.fields)) if (!PRIM.includes(f?.type)) throw badRequest(`field ${k}: type must be one of ${PRIM.join(', ')}`); return s; },
    /** Registers a new version. Registering an incompatible schema as the same contract is allowed only as a higher version number, so breakage is always visible as a version bump. */
    async register(principal, name, version, schema) {
      need(ctx, principal, 'integration.manage'); this.validateSchema(schema); if (!Number.isInteger(version) || version < 1) throw badRequest('version must be a positive integer'); if (!/^[a-z][a-z0-9._-]{1,60}$/.test(name)) throw badRequest('bad contract name');
      const prev = await one(ctx, 'SELECT version,schema FROM b7_contract_versions WHERE name=$1 ORDER BY version DESC LIMIT 1', [name]); if (prev && version <= Number(prev.version)) throw conflict(`version must exceed ${prev.version}`, 'version_not_increasing');
      const cmp = prev ? this.compare(JSON.parse(prev.schema), schema) : { compatible: true, breaking: [], additive: [] }; if (prev && !cmp.compatible && version === Number(prev.version) + 0) throw conflict('breaking change needs a new version', 'breaking_change');
      if (prev) await ctx.db.query("UPDATE b7_contract_versions SET status='supported' WHERE name=$1 AND status='current'", [name]);
      await ctx.db.query("INSERT INTO b7_contract_versions (name,version,schema,status,created_at) VALUES ($1,$2,$3,'current',$4)", [name, version, JSON.stringify(schema), nowIso(ctx)]); return { name, version, compatibleWithPrevious: cmp.compatible, breaking: cmp.breaking };
    },
    async deprecate(principal, name, version, sunsetIso) { need(ctx, principal, 'integration.manage'); if (!Number.isFinite(ms(sunsetIso)) || ms(sunsetIso) <= ctx.clock.now()) throw badRequest('sunset must be a future date'); const r = await ctx.db.query("UPDATE b7_contract_versions SET status='deprecated', deprecated_at=$3, sunset_at=$4 WHERE name=$1 AND version=$2 AND status<>'current'", [name, version, nowIso(ctx), new Date(ms(sunsetIso)).toISOString()]); if (!r.rowCount) throw conflict('only a non-current existing version can be deprecated'); return { deprecated: true }; },
    /** A caller asks for a version (header x-proctor-contract). Returns what it will get, and a warning with the sunset date when it is deprecated. */
    async negotiate(name, requested) {
      const v = await one(ctx, 'SELECT version,status,sunset_at FROM b7_contract_versions WHERE name=$1 AND version=$2', [name, Number(requested)]); if (!v) { const cur = await one(ctx, "SELECT version FROM b7_contract_versions WHERE name=$1 AND status='current'", [name]); if (!cur) throw notFound('unknown contract'); return { served: Number(cur.version), warning: `version ${requested} is not available; serving the current version` }; }
      if (v.status === 'retired' || (v.sunset_at && ms(v.sunset_at) < ctx.clock.now())) throw badRequest(`version ${requested} has been retired`, null, 'contract_retired'); return { served: Number(v.version), warning: v.status === 'deprecated' ? `version ${requested} is deprecated and will be retired on ${v.sunset_at}` : null };
    },
    async list(name) { return (await rows(ctx, `SELECT name,version,status,deprecated_at,sunset_at,created_at FROM b7_contract_versions ${name ? 'WHERE name=$1' : ''} ORDER BY name,version`, name ? [name] : [])); },
  }),
);
