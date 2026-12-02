import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';

const mfa = { amr: ['mfa'] };
async function withPolicy(x, lockdown = {}) {
  const t = await boot(); x.after(t.close); await seedExam(t);
  const admin = t.jwt('adm1', 'admin', mfa);
  const r = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: 'EX1', changeNote: 'lockdown test', settings: { lockdown } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const c = await startCandidate(t);
  const events = async (type) => (await t.db.query('SELECT payload FROM proctoring_events WHERE session_id=$1 AND type=$2', [c.sid, type])).rows;
  return { t, c, admin, events };
}

test('SEB URL allowlist and navigation: only https allowlisted hosts pass; tricks are refused and audited (PRO-SEB-007,008)', async (x) => {
  const { t, c, events } = await withPolicy(x, { urlAllowlist: ['library.example.ac.ke', '*.exams.example.org', 'https://docs.example.org/guides/*'] });
  const ask = (url) => c.live('POST', '/v1/live/lockdown/url', { url });
  assert.equal((await ask('https://library.example.ac.ke/book')).body.allowed, true);
  assert.equal((await ask('https://a.exams.example.org/x')).body.allowed, true);
  assert.equal((await ask('https://exams.example.org/x')).body.allowed, false, 'wildcard must not match the bare domain');
  assert.equal((await ask('https://docs.example.org/guides/a/b')).body.allowed, true);
  assert.equal((await ask('https://docs.example.org/other')).body.allowed, false);
  assert.equal((await ask('http://library.example.ac.ke/')).body.reason, 'scheme_not_allowed');
  assert.equal((await ask('https://library.example.ac.ke@evil.test/')).body.allowed, false);
  assert.equal((await ask('https://library.example.ac.ke.evil.test/')).body.allowed, false);
  assert.equal((await ask('https://10.0.0.5/')).body.reason, 'ip_literal_not_listed');
  assert.equal((await ask('javascript:alert(1)')).body.allowed, false);
  assert.ok((await events('navigation_blocked')).length >= 6);
  assert.equal((await c.live('POST', '/v1/live/lockdown/navigation', { action: 'new_window' })).body.allowed, false);
  assert.equal((await c.live('POST', '/v1/live/lockdown/navigation', { action: 'reload' })).body.allowed, true);
  assert.equal((await c.live('POST', '/v1/live/lockdown/navigation', { action: 'url', url: 'https://library.example.ac.ke/' })).body.allowed, true);
  assert.equal((await c.live('POST', '/v1/live/lockdown/navigation', { action: 'teleport' })).status, 400);
});

test('SEB clipboard, printing and screen-capture policies decide and audit reports (PRO-SEB-009,010,013)', async (x) => {
  const { c, events } = await withPolicy(x, { clipboard: 'within_exam' });
  let r = await c.live('POST', '/v1/live/lockdown/clipboard', { action: 'paste', target: 'exam' }); assert.equal(r.body.allowed, true);
  r = await c.live('POST', '/v1/live/lockdown/clipboard', { action: 'paste', target: 'external' }); assert.equal(r.body.allowed, false);
  assert.equal((await events('clipboard_attempt')).length, 1);
  assert.equal(JSON.stringify((await events('clipboard_attempt'))[0].payload).includes('content'), false);
  r = await c.live('POST', '/v1/live/lockdown/print', {}); assert.equal(r.body.allowed, false); assert.equal((await events('print_attempt')).length, 1);
  r = await c.live('POST', '/v1/live/lockdown/capture', { kind: 'screenshot' }); assert.equal(r.body.allowed, false); assert.equal((await events('screen_capture_attempt')).length, 1);
  assert.equal((await c.live('POST', '/v1/live/lockdown/capture', { kind: 'x' })).status, 400);
  assert.equal((await c.live('POST', '/v1/live/lockdown/nope', {})).status, 400);
});

test('SEB file transfer policy: names, types, sizes and dangerous double extensions (PRO-SEB-011)', async (x) => {
  const { c, events } = await withPolicy(x, { uploads: 'allow_types', transferTypes: ['pdf', 'png'], transferMaxBytes: 1000 });
  const up = (name, size = 10, direction = 'upload') => c.live('POST', '/v1/live/lockdown/transfer', { direction, name, size });
  assert.equal((await up('answer.pdf')).body.allowed, true);
  assert.equal((await up('answer.PDF')).body.allowed, true);
  assert.equal((await up('answer.pdf.exe')).body.reason, 'dangerous_type');
  assert.equal((await up('answer.docx')).body.reason, 'type_not_allowed');
  assert.equal((await up('answer')).body.reason, 'no_extension');
  assert.equal((await up('big.pdf', 5000)).body.reason, 'too_large');
  assert.equal((await up('a.pdf', 10, 'download')).body.reason, 'policy_blocks_transfers');
  assert.ok((await events('file_transfer_blocked')).length >= 5);
});

test('SEB prohibited applications: normalised matching, deduplicated alerts, assistive exemption (PRO-SEB-012)', async (x) => {
  const { t, c, events } = await withPolicy(x, {});
  let r = await c.live('POST', '/v1/live/lockdown/apps', { processes: ['explorer.exe', 'C:\\Program Files\\TeamViewer\\TeamViewer.EXE', 'chrome'] });
  assert.deepEqual(r.body.detected, ['teamviewer']); assert.equal(r.body.clean, false);
  r = await c.live('POST', '/v1/live/lockdown/apps', { processes: ['TeamViewer'] });
  assert.deepEqual(r.body.newlyRecorded, []);
  assert.equal((await events('prohibited_app_detected')).length, 1);
  assert.equal((await t.db.query("SELECT 1 FROM proctoring_alerts WHERE session_id=$1 AND status='open'", [c.sid])).rows.length >= 1, true, 'a human-review alert exists');
  assert.equal((await c.live('POST', '/v1/live/lockdown/apps', { processes: 'x' })).status, 400);
});

test('SEB virtual machine policy: weak signals are not violations; strong ones alert; exceptions allow (PRO-SEB-014)', async (x) => {
  const { c, events } = await withPolicy(x, {});
  let r = await c.live('POST', '/v1/live/lockdown/vm', { indicators: ['low_resource_profile'] }); assert.equal(r.body.verdict, 'none');
  r = await c.live('POST', '/v1/live/lockdown/vm', { indicators: ['vm_gpu'] }); assert.equal(r.body.verdict, 'possible'); assert.equal(r.body.allowed, true);
  assert.equal((await events('vm_detected')).length, 0);
  r = await c.live('POST', '/v1/live/lockdown/vm', { indicators: ['hypervisor_flag', 'vm_gpu'] }); assert.equal(r.body.verdict, 'detected'); assert.equal(r.body.allowed, false);
  assert.equal((await events('vm_detected')).length, 1);
  assert.equal((await c.live('POST', '/v1/live/lockdown/vm', { indicators: ['bogus'] })).status, 400);
});

test('SEB device instructions are generated from the real frozen policy (PRO-SEB-018)', async (x) => {
  const { t, c } = await withPolicy(x, { mode: 'none' });
  const r = await c.live('GET', '/v1/live/lockdown/instructions?os=windows');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const s = t.ctx.svc.deviceInstructions.forPolicy({ lockdown: { mode: 'seb', clipboard: 'block', printing: 'block', downloads: 'block', uploads: 'block', urlAllowlist: ['a.example.org'], prohibitedApps: ['anydesk'] }, webcam: { mode: 'required' } }, 'macos');
  assert.ok(s.restrictions.some((l) => l.includes('a.example.org')) && s.restrictions.some((l) => l.includes('anydesk')) && s.restrictions.some((l) => l.includes('camera')));
  assert.throws(() => t.ctx.svc.deviceInstructions.forPolicy({ lockdown: { mode: 'seb' } }, 'amiga'), /os must be/);
});

test('policy validation rejects malformed lockdown settings (PRO-SEB-007,011)', async (x) => {
  const t = await boot(); x.after(t.close);
  const errs = t.ctx.svc.featureToggles.validate({ lockdown: { mode: 'seb', urlAllowlist: ['http://x.org/a'], clipboard: 'maybe', transferMaxBytes: -1 } }, { partial: true });
  assert.ok(errs.filter((e) => e.severity === 'error').length >= 3);
});
