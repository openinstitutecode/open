import net from 'node:net';
import { defineService } from '../../kernel/define.js';
import { put, rows, one, nowIso } from './_util.js';
import { ms } from '../../kernel/util.js';

/** Same IPv4 /24 or IPv6 /48 counts as the same network for this purpose (carrier-grade NAT and DHCP renewals move within it). */
export const prefix = (ip) => { const v = net.isIP(ip); if (v === 4) return ip.split('.').slice(0, 3).join('.'); if (v === 6) return ip.toLowerCase().split(':').slice(0, 3).join(':'); return null; };

export default defineService(
  { code: 'PRO-B7-MED-019', key: 'b7NetworkHandover', name: 'Network Handover Recovery', status: 'built' },
  (ctx) => ({
    classify(prev, now) {
      if (!prev) return { kind: 'first' }; if (prev.ip === now.ip) return { kind: 'none' }; const same = prefix(prev.ip) && prefix(prev.ip) === prefix(now.ip);
      if (same) return { kind: 'address_renewal', needsRebind: false }; const typeChanged = prev.conn_type && now.connType && prev.conn_type !== now.connType; const gapMs = ctx.clock.now() - ms(prev.at);
      return typeChanged && gapMs < 120000 ? { kind: 'handover', needsRebind: true, note: `moved from ${prev.conn_type} to ${now.connType}` } : { kind: 'address_change', needsRebind: true, note: 'different network' };
    },
    /** Records the address a session request came from and says whether the candidate's media and signing session need re-binding. A handover is recovery, not misconduct; an unexplained address change is recorded for a human. */
    async observe(sessionId, { ip, connType = null }) {
      if (net.isIP(ip) === 0) return { kind: 'unknown', needsRebind: false };
      const prev = await one(ctx, 'SELECT ip,conn_type,at FROM b7_network_observations WHERE session_id=$1 ORDER BY at DESC LIMIT 1', [sessionId]); const c = this.classify(prev, { ip, connType });
      if (c.kind !== 'none') await put(ctx, 'b7_network_observations', { session_id: sessionId, ip, conn_type: connType, classification: c.kind, at: nowIso(ctx) });
      if (c.kind === 'address_change') await ctx.record(sessionId, { type: 'network_change', payload: { from: prefix(prev.ip), to: prefix(ip), note: c.note } }).catch(() => {});
      return { ...c, previousIp: prev?.ip || null };
    },
    async history(sessionId) { return rows(ctx, 'SELECT ip,conn_type,classification,at FROM b7_network_observations WHERE session_id=$1 ORDER BY at', [sessionId]); },
  }),
);
