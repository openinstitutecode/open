import { defineService } from '../../kernel/define.js';
import { need, rows, one } from './_util.js';

export const classify = (err) => { const e = String(err || '').toLowerCase(); if (/timeout|timed out|abort/.test(e)) return 'timeout'; if (/enotfound|getaddrinfo|dns/.test(e)) return 'dns'; if (/econnrefused|econnreset|socket|fetch failed/.test(e)) return 'connection'; if (/\b401\b|\b403\b|signature|unauthori/.test(e)) return 'authentication'; if (/\b4\d\d\b/.test(e)) return 'client_error'; if (/\b5\d\d\b/.test(e)) return 'server_error'; if (/tls|certificate|ssl/.test(e)) return 'tls'; return 'other'; };
const ADVICE = { timeout: 'The remote service is slow or unreachable from here; check its status and our outbound network.', dns: 'The host name does not resolve; check the configured URL.', connection: 'Nothing is accepting connections at the address; check the service and firewall.', authentication: 'The remote side rejects our signature or credentials; check the shared secret and clock.', client_error: 'The remote side rejects the request shape; compare the payload with the contract.', server_error: 'The remote service is failing; retries continue automatically.', tls: 'Certificate problem; check the remote certificate chain and our trust settings.', other: 'See the error text.' };

export default defineService(
  { code: 'PRO-B7-INT-022', key: 'b7IntegrationFailures', name: 'Integration Failure Reporting', status: 'built' },
  (ctx) => ({
    /** Groups every failing delivery and pull by target and cause, with first/last seen and what to do about it. */
    async report(principal, { sinceIso = new Date(ctx.clock.now() - 24 * 3600000).toISOString() } = {}) {
      need(ctx, principal, 'integration.manage'); const groups = new Map();
      for (const r of await rows(ctx, "SELECT target,status,attempts,last_error,created_at FROM integration_outbox WHERE status IN ('failed','dead') AND created_at >= $1", [sinceIso])) { const cause = classify(r.last_error); const k = `${String(r.target).slice(0, 80)}|${cause}`; const g = groups.get(k) || { channel: 'outbox', target: String(r.target).slice(0, 80), cause, failing: 0, dead: 0, firstSeen: r.created_at, lastSeen: r.created_at, example: String(r.last_error || '').slice(0, 160) }; g.failing++; if (r.status === 'dead') g.dead++; if (r.created_at < g.firstSeen) g.firstSeen = r.created_at; if (r.created_at > g.lastSeen) g.lastSeen = r.created_at; groups.set(k, g); }
      for (const r of await rows(ctx, 'SELECT resource,last_error,last_ok_at FROM portal_pull_state WHERE last_error IS NOT NULL')) { const cause = classify(r.last_error); groups.set(`pull:${r.resource}|${cause}`, { channel: 'pull', target: r.resource, cause, failing: 1, dead: 0, firstSeen: r.last_ok_at, lastSeen: r.last_ok_at, example: String(r.last_error).slice(0, 160) }); }
      const out = [...groups.values()].map((g) => ({ ...g, advice: ADVICE[g.cause] })).sort((a, b) => b.dead - a.dead || b.failing - a.failing); const pending = Number((await one(ctx, "SELECT COUNT(*) AS n FROM integration_outbox WHERE status='pending'")).n);
      return { since: sinceIso, groups: out, totals: { failing: out.reduce((a, g) => a + g.failing, 0), dead: out.reduce((a, g) => a + g.dead, 0), pending } };
    },
  }),
);
