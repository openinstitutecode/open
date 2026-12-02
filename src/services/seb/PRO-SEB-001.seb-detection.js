import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-SEB-001', key: 'sebDetection', name: 'SEB Compatibility', status: 'built' },
  () => ({
    /**
     * Reads the client's SEB claim from the User-Agent ("... SEB/<version>") and the OS from the same header.
     * IMPORTANT: this is an UNAUTHENTICATED claim — a normal browser can send any User-Agent. Nothing may trust
     * it as proof of lockdown; PRO-SEB-005 requires Browser Exam Key / Config Key proof as well.
     */
    detect(headers) {
      const ua = String(headers['user-agent'] || '');
      const m = /\bSEB\/(\d+(?:\.\d+){1,3})\b/.exec(ua);
      const os = /Windows/i.test(ua) ? 'windows' : /Macintosh|Mac OS X/i.test(ua) ? (/iPad|iPhone/.test(ua) ? 'ios' : 'macos') : /iPad|iPhone/.test(ua) ? 'ios' : /Android/i.test(ua) ? 'android' : /Linux/i.test(ua) ? 'linux' : 'unknown';
      return {
        claimsSeb: !!m,
        version: m ? m[1] : null,
        os,
        hasRequestHash: typeof headers['x-safeexambrowser-requesthash'] === 'string',
        hasConfigKeyHash: typeof headers['x-safeexambrowser-configkeyhash'] === 'string',
        userAgent: ua,
      };
    },
  }),
);
