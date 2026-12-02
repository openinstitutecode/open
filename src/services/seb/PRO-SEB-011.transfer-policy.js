import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { lockdownOf } from './_lockdown.js';

const NEVER = new Set(['exe', 'msi', 'bat', 'cmd', 'com', 'scr', 'ps1', 'vbs', 'js', 'jar', 'sh', 'app', 'dmg', 'apk', 'dll', 'lnk', 'html', 'htm', 'svg', 'zip', 'rar', '7z']);

export default defineService(
  { code: 'PRO-SEB-011', key: 'transferPolicy', name: 'Download and Upload Policy', status: 'blackbox',
    limitations: 'File choice and drops are judged by name, size and type only and the input is cleared when refused (tested in Chromium). Real Safe Exam Browser was not available, so SEB-side enforcement has not been run. The in-page guard (public/lockdown-client.js) runs in a real Chromium page and is tested there; the page cannot stop OS-level capture, other applications, or a user who disables scripts, so SEB or an OS control remains the backstop.', },
  (ctx) => ({
    decide(session, { direction, name, size }) {
      if (!['download', 'upload'].includes(direction)) throw badRequest('direction must be download or upload');
      if (typeof name !== 'string' || !name || name.length > 255) throw badRequest('name required (max 255 chars)');
      if (!Number.isInteger(size) || size < 0) throw badRequest('size must be a non-negative integer');
      const l = lockdownOf(session);
      const mode = (direction === 'download' ? l.downloads : l.uploads) || 'block';
      if (mode === 'block') return { allowed: false, reason: 'policy_blocks_transfers' };
      const parts = name.toLowerCase().split('.').slice(1);
      const ext = parts[parts.length - 1] || '';
      if (!ext) return { allowed: false, reason: 'no_extension' };
      if (parts.some((p) => NEVER.has(p))) return { allowed: false, reason: 'dangerous_type' };
      if (!(l.transferTypes || []).map((t) => t.toLowerCase().replace(/^\./, '')).includes(ext)) return { allowed: false, reason: 'type_not_allowed', ext };
      if (size > (l.transferMaxBytes || 0)) return { allowed: false, reason: 'too_large', limit: l.transferMaxBytes };
      return { allowed: true, ext };
    },
    async evaluate(session, report) {
      const d = this.decide(session, report);
      if (!d.allowed) await ctx.record(session.id, { type: 'file_transfer_blocked', source: 'server:transfer-policy', payload: { direction: report.direction, reason: d.reason, ext: (report.name.split('.').pop() || '').slice(0, 10).toLowerCase() } });
      return d;
    },
  }),
);
