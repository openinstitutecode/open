import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { coverage, list, record } from './_runs.js';

const CLASSES = ['integrated', 'usb', 'phone_secondary'];
const browserOf = (ua) => (/Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Other');
const osOf = (ua) => (/Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Other');

export default defineService(
  { code: 'PRO-QA-004', key: 'cameraCompatTests', name: 'Camera Compatibility Tests', status: 'blackbox',
    limitations: 'Two parts. (1) Tested: field analytics from real candidate sessions, i.e. webcam pre-flight outcomes grouped by browser and operating system, showing where cameras fail. (2) Tested as a recorder only: a manual matrix of integrated cameras, USB cameras and phone second cameras per OS and browser. No camera of any kind has been tested by this code; the matrix starts empty.' },
  (ctx) => ({
    async record(principal, { deviceClass, os, browser, result, notes = null }) {
      if (!CLASSES.includes(deviceClass)) throw badRequest(`deviceClass must be one of ${CLASSES.join(', ')}`);
      return record(ctx, principal, 'camera_compat', { deviceClass, os, browser }, result, { notes: notes ? String(notes).slice(0, 500) : null });
    },
    async matrix(principal, { oses, browsers }) {
      const runs = await list(ctx, principal, 'camera_compat');
      const required = CLASSES.flatMap((c) => oses.flatMap((o) => browsers.map((b) => ({ deviceClass: c, os: o, browser: b }))));
      return coverage(runs, required, (s) => `${s.deviceClass}|${s.os}|${s.browser}`);
    },
    /** What actually happened to candidates: share of pre-flight checks that were ready, per browser/OS. */
    async fieldReport(principal, { minSamples = 5 } = {}) {
      await ctx.svc.rbac.authorize(principal, 'report.view');
      const rows = (await ctx.db.query("SELECT a.payload, s.user_agent FROM session_attestations a JOIN proctoring_sessions s ON s.id=a.session_id WHERE a.kind='webcam_preflight' AND s.institution_id=$1", [principal.inst])).rows;
      const g = new Map();
      for (const r of rows) { const ua = r.user_agent || ''; const k = `${osOf(ua)}|${browserOf(ua)}`; const cur = g.get(k) || { os: osOf(ua), browser: browserOf(ua), checks: 0, ready: 0, issues: {} }; const p = pj(r.payload, {}); cur.checks++; if (p.ready) cur.ready++; for (const i of p.issues || []) cur.issues[i.code] = (cur.issues[i.code] || 0) + 1; g.set(k, cur); }
      return [...g.values()].map((c) => ({ ...c, readyRate: +(c.ready / c.checks).toFixed(3), reliable: c.checks >= minSamples })).sort((a, b) => a.readyRate - b.readyRate);
    },
  }),
);
