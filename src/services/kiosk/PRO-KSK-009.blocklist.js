import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { j, pj } from '../../kernel/util.js';

const MAX_ENTRIES = 300;
export default defineService(
  { code: 'PRO-KSK-009', key: 'kioskBlocklist', name: 'Prohibited-Application List Distribution', status: 'built' },
  (ctx) => {
    const latest = async () => (await ctx.db.query('SELECT * FROM kiosk_blocklist_versions ORDER BY version DESC LIMIT 1')).rows[0] || null;
    return {
      /** Publishes a new version that adds to (or removes from) the list built into the kiosk. */
      async publish(principal, { entries = [], remove = [], allow = [], note = '' }) {
        await ctx.svc.rbac.authorize(principal, 'policy.edit');
        if (!Array.isArray(entries) || entries.length > MAX_ENTRIES) throw badRequest(`entries[] up to ${MAX_ENTRIES}`);
        const clean = entries.map((e) => {
          if (!e?.id || !/^[\w.-]{1,40}$/.test(e.id)) throw badRequest('every entry needs an id (letters, digits, dot, dash)');
          const names = (e.names || []).map(String).filter((n) => n && n.length <= 80);
          const pathGlobs = (e.pathGlobs || []).map(String).filter((n) => n && n.length <= 200);
          if (!names.length && !pathGlobs.length) throw badRequest(`entry ${e.id} needs names or pathGlobs`);
          return { id: e.id, category: e.category || 'automation', names, pathGlobs, severity: ['medium', 'high', 'critical'].includes(e.severity) ? e.severity : 'high' };
        });
        const cur = await latest();
        const version = (cur ? Number(cur.version) : 0) + 1;
        const body = { entries: clean, remove: remove.map(String).slice(0, MAX_ENTRIES), allow: allow.map(String).slice(0, MAX_ENTRIES) };
        await ctx.db.query('INSERT INTO kiosk_blocklist_versions (version, entries, note, created_by, created_at) VALUES ($1,$2,$3,$4,$5)', [version, j(body), String(note).slice(0, 200), principal.userRef, ctx.nowIso()]);
        await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'kiosk.blocklist.publish', targetType: 'blocklist', targetId: String(version), details: { added: clean.length, removed: body.remove.length } });
        return { version };
      },
      /** The signed document for the newest version, or null when none was ever published (the kiosk then uses only its built-in list). */
      async signedCurrent() {
        const cur = await latest();
        if (!cur) return null;
        return ctx.svc.kioskSigning.sign('blocklist', { version: Number(cur.version), ...pj(cur.entries) }, { ttlMs: 24 * 3600000 });
      },
      async since(version) {
        const cur = await latest();
        if (!cur || Number(cur.version) <= Number(version || 0)) return { doc: null, version: cur ? Number(cur.version) : 0 };
        return { doc: await this.signedCurrent(), version: Number(cur.version) };
      },
    };
  },
);
