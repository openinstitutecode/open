import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { need, rows, nowIso } from './_util.js';
import { OPTIONAL_PROVIDERS } from '../../lib/service-manifest.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-OPS-006', key: 'b7Dependencies', name: 'External Dependency Register', status: 'built' },
  (ctx) => ({
    /** Records what we know about each outside service we depend on: who owns the relationship, the service level promised, what personal data it sees, what we do when it is down, and when the contract renews. */
    async upsert(principal, d) {
      need(ctx, principal, 'ops.manage'); if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(String(d?.provider))) throw badRequest('provider must be a short lowercase id'); if (!d.owner || !d.fallback) throw badRequest('owner and fallback are required: a dependency nobody owns and with no fallback is a risk'); if (d.contractRenewsOn && !Number.isFinite(ms(d.contractRenewsOn))) throw badRequest('contractRenewsOn must be a date');
      await ctx.db.query('INSERT INTO b7_dependencies (provider,kind,owner,sla,data_processed,fallback,contract_renews_on,notes,updated_by,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (provider) DO UPDATE SET kind=$2, owner=$3, sla=$4, data_processed=$5, fallback=$6, contract_renews_on=$7, notes=$8, updated_by=$9, updated_at=$10', [d.provider, String(d.kind || 'service').slice(0, 40), String(d.owner).slice(0, 120), d.sla ? String(d.sla).slice(0, 200) : null, d.dataProcessed ? String(d.dataProcessed).slice(0, 300) : null, String(d.fallback).slice(0, 300), d.contractRenewsOn ? new Date(ms(d.contractRenewsOn)).toISOString() : null, d.notes ? String(d.notes).slice(0, 500) : null, principal.userRef, nowIso(ctx)]); return { provider: d.provider };
    },
    /** The register joined with what the running configuration actually uses: configured providers with no entry (undocumented dependencies), entries for providers not configured, contracts renewing within 60 days, and entries missing an SLA or data description. */
    async review(principal) {
      need(ctx, principal, 'ops.manage'); const reg = await rows(ctx, 'SELECT * FROM b7_dependencies'); const have = new Map(reg.map((r) => [r.provider, r])); const configured = OPTIONAL_PROVIDERS.filter((p) => { try { return p.configured(ctx.config); } catch { return false; } }).map((p) => p.id);
      return { registered: reg.length, undocumented: configured.filter((id) => !have.has(id)), registeredButNotConfigured: reg.map((r) => r.provider).filter((p) => !configured.includes(p) && OPTIONAL_PROVIDERS.some((o) => o.id === p)), renewingSoon: reg.filter((r) => r.contract_renews_on && ms(r.contract_renews_on) - ctx.clock.now() < 60 * 86400000).map((r) => ({ provider: r.provider, on: r.contract_renews_on, expired: ms(r.contract_renews_on) < ctx.clock.now() })), missingDetail: reg.filter((r) => !r.sla || !r.data_processed).map((r) => r.provider), configured };
    },
    async list() { return rows(ctx, 'SELECT * FROM b7_dependencies ORDER BY provider'); },
  }),
);
