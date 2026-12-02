import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { uuid } from '../../kernel/util.js';

const cmp = (a, b) => { const A = String(a).split('.').map(Number), B = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (A[i] || 0) - (B[i] || 0); if (d) return d; } return 0; };
const VER = /^\d+\.\d+\.\d+$/;

export default defineService(
  {
    code: 'PRO-KSK-010', key: 'kioskUpdates', name: 'Kiosk Release Registry and Signed Update Manifests', status: 'built',
    limitations: 'The server signs manifests for installers someone registers. Producing, code-signing and hosting the installers themselves is a release-pipeline job that is not part of this batch.',
  },
  (ctx) => ({
    async register(principal, r) {
      await ctx.svc.rbac.authorize(principal, 'release.manage');
      if (!['windows', 'macos'].includes(r.platform)) throw badRequest('platform must be windows or macos');
      if (!['x64', 'arm64', 'ia32'].includes(r.arch)) throw badRequest('arch must be x64, arm64 or ia32');
      if (!VER.test(String(r.version))) throw badRequest('version must be x.y.z');
      if (!/^https:\/\//.test(String(r.url))) throw badRequest('url must be https');
      if (!/^[0-9a-f]{64}$/.test(String(r.sha256))) throw badRequest('sha256 must be 64 hex characters');
      if (!Number.isInteger(r.size) || r.size <= 0) throw badRequest('size must be a positive integer');
      const id = uuid();
      await ctx.db.query('INSERT INTO kiosk_releases (id, platform, arch, version, url, sha256, size, mandatory, min_version, notes, published, created_by, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,$11,$12)',
        [id, r.platform, r.arch, r.version, r.url, r.sha256, r.size, r.mandatory ? 1 : 0, r.minVersion && VER.test(r.minVersion) ? r.minVersion : null, String(r.notes || '').slice(0, 300), principal.userRef, ctx.nowIso()]);
      return { id, published: false };
    },
    async publish(principal, id) {
      await ctx.svc.rbac.authorize(principal, 'release.manage');
      const u = await ctx.db.query('UPDATE kiosk_releases SET published=1 WHERE id=$1', [id]);
      if (!u.rowCount) throw badRequest('unknown release');
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'kiosk.release.publish', targetType: 'release', targetId: id, details: {} });
      return { id, published: true };
    },
    /** Answers the kiosk's update check with a signed manifest for the newest published release, or { upToDate: true }. */
    async manifest({ platform, arch, version }) {
      if (!VER.test(String(version))) throw badRequest('version must be x.y.z');
      const rows = (await ctx.db.query('SELECT * FROM kiosk_releases WHERE platform=$1 AND arch=$2 AND published=1', [platform, arch])).rows.sort((a, b) => cmp(b.version, a.version));
      const top = rows[0];
      if (!top || cmp(top.version, version) <= 0) return { upToDate: true, serverTime: ctx.clock.now() };
      const minVersion = rows.reduce((m, r) => (r.min_version && cmp(r.min_version, m) > 0 ? r.min_version : m), '0.0.0');
      const doc = ctx.svc.kioskSigning.sign('update', { platform, arch, version: top.version, url: top.url, sha256: top.sha256, size: Number(top.size), mandatory: !!Number(top.mandatory), minVersion, notes: top.notes || '' }, { ttlMs: 6 * 3600000 });
      return { ...doc, upToDate: false, serverTime: ctx.clock.now() };
    },
  }),
);
