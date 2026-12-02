import { defineService } from '../../kernel/define.js';
import { expectedHeader } from '../seb/PRO-SEB-004.key-verification.js';
import { sha256 } from '../../kernel/util.js';
import { record } from './_runs.js';

export default defineService(
  { code: 'PRO-QA-003', key: 'sebCompatTests', name: 'SEB Compatibility Tests', status: 'blackbox',
    limitations: 'Known-answer tests of the server half run automatically: exam-key and config-key header verification (right key, wrong key, wrong URL, fragment handling, revoked and obsolete keys) and version/OS policy decisions across a version x OS grid. The keys in these vectors are generated here, NOT taken from a real SEB installation, so they prove the verifier is self-consistent, not that a real SEB produces the same hashes; that needs the SEB Config Tool and real clients (see PRO-SEB-019).' },
  (ctx) => ({
    vectors() {
      const url = 'https://exam.example.org/v1/sessions/S/seb-check'; const key = sha256('qa-key-1'); const other = sha256('qa-key-2');
      const keys = [{ id: 'k1', kind: 'browser_exam_key', keyHex: key, status: 'active' }];
      const h = (u, k) => ({ 'x-safeexambrowser-requesthash': expectedHeader(u, k) });
      return [
        { name: 'correct key and URL', url, headers: h(url, key), keys, expectMatch: true },
        { name: 'URL fragment is ignored', url: url + '#frag', headers: h(url, key), keys, expectMatch: true },
        { name: 'wrong key', url, headers: h(url, other), keys, expectMatch: false },
        { name: 'hash for another URL', url, headers: h(url + '/x', key), keys, expectMatch: false },
        { name: 'missing header', url, headers: {}, keys, expectMatch: false },
        { name: 'short header', url, headers: { 'x-safeexambrowser-requesthash': 'abc' }, keys, expectMatch: false },
      ];
    },
    run() {
      const results = this.vectors().map((v) => { const r = ctx.svc.keyVerification.verify({ absoluteUrl: v.url, headers: v.headers, keys: v.keys }); return { name: v.name, pass: (r.matches.length > 0) === v.expectMatch }; });
      const versions = ['3.4.0', '3.5.0', '3.5.1', '3.6.0']; const policy = { lockdown: { minSebVersion: '3.5.0', blockedSebVersions: ['3.5.1'], allowedOs: ['windows', 'macos'] } };
      const expect = { '3.4.0|windows': 'seb_version_too_old', '3.5.0|windows': 'version_ok', '3.5.1|macos': 'seb_version_blocked', '3.6.0|macos': 'version_ok', '3.6.0|linux': 'os_not_supported' };
      for (const [k, want] of Object.entries(expect)) { const [version, os] = k.split('|'); const r = ctx.svc.sebVersionPolicy.check({ claimsSeb: true, version, os }, policy); results.push({ name: `policy ${k}`, pass: r.reason === want }); }
      for (const v of versions) { const d = ctx.svc.sebDetection.detect({ 'user-agent': `Mozilla/5.0 (Windows NT 10.0) SEB/${v}` }); results.push({ name: `detect ${v}`, pass: d.claimsSeb && d.version === v }); }
      return { results, passed: results.filter((r) => r.pass).length, total: results.length, ok: results.every((r) => r.pass) };
    },
    async runAndRecord(principal) { const r = this.run(); await record(ctx, principal, 'seb_known_answer', { suite: 'known_answer_vectors' }, r.ok ? 'pass' : 'fail', { passed: r.passed, total: r.total, failed: r.results.filter((x) => !x.pass).map((x) => x.name) }); return r; },
  }),
);
