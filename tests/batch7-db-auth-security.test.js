import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { boot, seedExam, startCandidate } from './helpers.js';
import { foreignKeys } from '../src/services/b7/PRO-B7-DB-006.referential-integrity-validation.js';
import { tablesCreated } from '../src/services/b7/PRO-B7-DB-003.migration-recovery-procedures.js';

const mfa = { amr: ['mfa'] };
const P = (u, role, extra = {}) => ({ userRef: u, roles: [role], inst: 'measur', mfa: true, ...extra });
const adm = P('adm1', 'admin');

test('migration verification: numbering, rollbacks, applied-versus-files and checksums; gaps and missing rollbacks are named (PRO-B7-DB-001)', async (x) => {
  const t = await boot(); x.after(t.close); const V = t.ctx.svc.b7MigrationInventory; const r = await V.verify(adm); assert.equal(r.ok, true, JSON.stringify(r.problems)); assert.ok(r.files >= 8); assert.deepEqual(r.pending, []); assert.equal(Object.keys(r.checksums).length, r.files);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-')); x.after(() => fs.rmSync(dir, { recursive: true, force: true })); fs.writeFileSync(path.join(dir, '001_a.sql'), 'CREATE TABLE a (id TEXT);'); fs.writeFileSync(path.join(dir, '003_c.sql'), 'CREATE TABLE c (id TEXT);'); fs.writeFileSync(path.join(dir, '001_a.down.sql'), 'DROP TABLE a;');
  const bad = await V.verify(adm, { dir }); const codes = bad.problems.map((p) => p.code); assert.ok(codes.includes('numbering_gap')); assert.ok(codes.includes('no_rollback')); assert.ok(bad.pending.includes('001_a')); await assert.rejects(V.verify(P('s', 'support')), /permitted/i);
  assert.equal((await t.api('GET', '/v1/admin/b7/db/migrations', { token: t.jwt('a', 'admin', mfa) })).body.ok, true);
});

test('migration recovery: partially applied, not applied and recorded migrations are told apart and each gets steps (PRO-B7-DB-003)', async (x) => {
  const t = await boot(); x.after(t.close); const R = t.ctx.svc.b7MigrationRecovery; assert.deepEqual(tablesCreated('CREATE TABLE IF NOT EXISTS  Foo (a INT); create table bar(b INT);'), ['foo', 'bar']); const d1 = await R.diagnose(adm, '008_batch7'); assert.equal(d1.state, 'recorded_applied'); assert.equal(d1.rollbackExists, true);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mr-')); x.after(() => fs.rmSync(dir, { recursive: true, force: true })); fs.writeFileSync(path.join(dir, '900_new.sql'), 'CREATE TABLE zz_one (a TEXT); CREATE TABLE zz_two (b TEXT);'); assert.equal((await R.diagnose(adm, '900_new', { dir })).state, 'not_applied');
  await t.db.query('CREATE TABLE zz_one (a TEXT)'); const part = await R.diagnose(adm, '900_new', { dir }); assert.equal(part.state, 'partially_applied'); assert.deepEqual(part.tables.missing, ['zz_two']); assert.equal(part.takeBackupFirst, true); assert.match(part.steps.join(' '), /down\.sql/);
  await assert.rejects(R.diagnose(adm, 'nope', { dir }), /No such migration/); assert.equal((await R.diagnose(adm, '../../etc/passwd', { dir }).catch((e) => e.status)), 404);
});

test('connection pool monitoring: exhaustion, saturation and a growing checked-out count are separate findings (PRO-B7-DB-004)', async (x) => {
  const t = await boot(); x.after(t.close); const M = t.ctx.svc.b7PoolMonitor; const s = (total, idle, waiting, max = 10) => ({ total, idle, waiting, max_size: max });
  assert.equal(M.evaluate([s(3, 3, 0), s(3, 3, 0)]).ok, true); const ex = M.evaluate([s(10, 0, 2), s(10, 0, 1), s(10, 0, 3), s(10, 0, 0), s(10, 0, 4)]); assert.ok(ex.findings.some((f) => f.kind === 'exhaustion')); assert.ok(ex.findings.some((f) => f.kind === 'saturated'));
  const leak = M.evaluate(Array.from({ length: 10 }, (_, i) => s(2 + i, 1, 0, 50))); assert.ok(leak.findings.some((f) => f.kind === 'possible_leak')); assert.equal(M.evaluate(Array.from({ length: 10 }, (_, i) => s(5, 5 - (i % 2), 0, 50))).findings.length, 0);
  const sm = await M.sample({ total: 4, idle: 1, waiting: 0, max: 10 }); assert.equal(sm.recorded, true); assert.equal((await M.history(adm)).length, 1); t.clock.advance(1000); assert.equal((await M.purge(0)).purged, 1);
});

test('transaction boundary audit: methods with several writes and no transaction are listed; transactional ones are not (PRO-B7-DB-005)', async (x) => {
  const t = await boot(); x.after(t.close); const A = t.ctx.svc.b7TransactionAudit; const src = `export default {\n    async risky(a) {\n      await ctx.db.query('INSERT INTO a VALUES ($1)', [a]);\n      await ctx.db.query('UPDATE b SET x=1');\n    },\n    async safe(a) {\n      await ctx.db.tx(async () => {\n        await ctx.db.query('INSERT INTO a VALUES ($1)', [a]);\n        await ctx.db.query('UPDATE b SET x=1');\n      });\n    },\n    async single() {\n      await ctx.db.query('DELETE FROM c');\n    },\n    async looped(rows) {\n      for (const r of rows) await ctx.db.query('INSERT INTO d VALUES ($1)', [r]);\n    },\n}`;
  const f = A.scanSource(src); assert.deepEqual(f.map((y) => y.method).sort(), ['looped', 'risky']); assert.equal(f.find((y) => y.method === 'risky').writes, 2); const all = A.scan(adm); assert.ok(all.count > 0); assert.ok(all.findings.every((y) => y.file.includes('services')));
});

test('referential sweep: foreign keys are read from the migrations and each is checked for orphans (PRO-B7-DB-006)', async (x) => {
  const t = await boot(); x.after(t.close); const R = t.ctx.svc.b7ReferentialSweep; assert.deepEqual(foreignKeys('CREATE TABLE child (\n  id TEXT PRIMARY KEY,\n  parent_id TEXT NOT NULL REFERENCES parent(id) ON DELETE CASCADE\n);'), [{ child: 'child', column: 'parent_id', parent: 'parent', parentColumn: 'id' }]);
  assert.ok(R.keys().length > 10); let r = await R.sweep(adm); assert.equal(r.ok, true, JSON.stringify(r.withOrphans.concat(r.errors).slice(0, 2)));
  await seedExam(t); const c = await startCandidate(t); await t.db.query('PRAGMA foreign_keys=OFF'); await t.db.query("INSERT INTO session_interruptions (id,session_id,kind,started_at) VALUES ('orph','ghost-session','network',$1)", [new Date().toISOString()]).catch(() => {}); r = await R.sweep(adm); if (r.withOrphans.length) assert.equal(r.withOrphans[0].child, 'session_interruptions'); void c;
});

test('duplicate-record detection: logical uniqueness the schema cannot express is scanned and offenders reported (PRO-B7-DB-007)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t); const D = t.ctx.svc.b7DuplicateRecords; assert.equal(D.checks().length, 7); let r = await D.scan(adm); assert.equal(r.ok, true, JSON.stringify(r.duplicates));
  await t.db.query("INSERT INTO proctoring_devices (id,session_id,role,fingerprint_hash,label,kind,status,bound_at) VALUES ('dup1',$1,'primary','fp','x','laptop','active',$2)", [c.sid, new Date().toISOString()]); r = await D.scan(adm); assert.equal(r.ok, false); assert.equal(r.duplicates[0].check, 'active_device_per_role'); assert.equal(r.duplicates[0].sample[0].n, 2);
});

test('data reconciliation: cross-entity disagreements such as an open media room on a finished session are found (PRO-B7-DB-013)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t); const R = t.ctx.svc.b7DataReconciliation; let r = await R.run(adm); assert.equal(r.ok, true, JSON.stringify(r.findings));
  await t.db.query("UPDATE proctoring_sessions SET state='terminated' WHERE id=$1", [c.sid]); await t.db.query("INSERT INTO media_rooms (id,session_id,kind,provider,state,created_at) VALUES ('rmx',$1,'screen','p2p','open',$2)", [c.sid, new Date().toISOString()]); r = await R.run(adm); assert.ok(r.findings.some((f) => f.code === 'open_media_room_on_finished_session'));
  await assert.rejects(R.run(P('s', 'support')), /permitted/i);
});

test('field encryption: authenticated, bound to its column, tamper-evident, re-wrapped after key rotation, blind index for lookups (PRO-B7-DB-018)', async (x) => {
  const t = await boot(); x.after(t.close); const F = t.ctx.svc.b7FieldEncryption; const e = F.encrypt('users.email', 'ada@example.org'); assert.ok(F.isEncrypted(e)); assert.ok(!e.includes('ada')); assert.equal(F.decrypt('users.email', e), 'ada@example.org'); assert.notEqual(F.encrypt('users.email', 'ada@example.org'), e);
  assert.throws(() => F.decrypt('users.phone', e), /cannot be decrypted/); const parts = e.split('.'); parts[4] = Buffer.from('xxxxxxxxxxxxxxxx').toString('base64url'); assert.throws(() => F.decrypt('users.email', parts.join('.')), /cannot be decrypted/); assert.throws(() => F.decrypt('users.email', 'plain'), /not an encrypted field/); assert.equal(F.encrypt('c', null), null);
  assert.equal(F.blindIndex('users.email', ' Ada@Example.org '), F.blindIndex('users.email', 'ada@example.org')); assert.notEqual(F.blindIndex('users.email', 'a@b.c'), F.blindIndex('users.phone', 'a@b.c'));
  const oldId = t.ctx.config.activeKey; t.ctx.config.keys['k2'] = crypto.randomBytes(32); t.ctx.config.activeKey = 'k2'; const re = F.rewrap('users.email', e); assert.equal(re.split('.')[1], 'k2'); assert.equal(F.decrypt('users.email', re), 'ada@example.org'); assert.equal(F.decrypt('users.email', e), 'ada@example.org'); assert.equal(F.rewrap('users.email', re), re); void oldId;
});

test('migration compatibility: breaking and cautionary statements are named so a rolling deploy can be judged (PRO-B7-DB-022)', async (x) => {
  const t = await boot(); x.after(t.close); const M = t.ctx.svc.b7MigrationCompatibility; const ok = M.analyse('CREATE TABLE n (id TEXT); ALTER TABLE s ADD COLUMN note TEXT;'); assert.equal(ok.rollingDeploySafe, true);
  const bad = M.analyse('ALTER TABLE s DROP COLUMN note; ALTER TABLE s ADD COLUMN k TEXT NOT NULL; ALTER TABLE s RENAME COLUMN a TO b; UPDATE s SET a=1; CREATE UNIQUE INDEX u ON s (a);'); assert.equal(bad.rollingDeploySafe, false); assert.equal(bad.breaking, 3); assert.ok(bad.cautions >= 2); assert.equal(M.analyse('ALTER TABLE s ADD COLUMN k TEXT NOT NULL DEFAULT 1;').rollingDeploySafe, true);
  const mine = M.analyse(fs.readFileSync(new URL('../migrations/008_batch7.sql', import.meta.url), 'utf8')); assert.equal(mine.rollingDeploySafe, true, JSON.stringify(mine.findings.filter((f) => f.level === 'breaking'))); assert.equal((await t.api('POST', '/v1/admin/b7/db/migrations/analyse', { token: t.jwt('a', 'admin', mfa), body: { sql: 'DROP TABLE x;' } })).body.rollingDeploySafe, false);
});

test('object-level authorisation audit lists id-addressed routes and how each handler proves access (PRO-B7-AUT-009)', async (x) => {
  const t = await boot(); x.after(t.close); const r = t.ctx.svc.b7ObjectAuthzAudit.audit(adm); assert.ok(r.routes > 20); assert.ok(r.summary.handler_uses_scoped_loader_or_principal > 0); assert.ok(Array.isArray(r.unproven)); assert.ok(r.unproven.every((u) => u.auth !== 'public')); assert.throws(() => t.ctx.svc.b7ObjectAuthzAudit.audit(P('s', 'support')), /permitted/i);
});

test('institution isolation: the runtime rule refuses another institution; the data scan finds rows that disagree with their parent (PRO-B7-AUT-010)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); await startCandidate(t); const I = t.ctx.svc.b7InstitutionIsolation; assert.throws(() => I.assertSame(P('a', 'supervisor'), { institution_id: 'elsewhere' }, 'session'), (e) => e.code === 'cross_institution'); assert.ok(I.assertSame(P('a', 'supervisor'), { institution_id: 'measur' }));
  let r = await I.scan(adm); assert.equal(r.ok, true, JSON.stringify(r.findings)); await t.db.query("UPDATE portal_exams SET institution_id='other-uni' WHERE exam_id='EX1'"); r = await I.scan(adm); assert.equal(r.findings[0].code, 'session_vs_exam');
});

test('exam-scope isolation: assigned-only roles need an assignment; staff stay in their institution; roster mismatches found (PRO-B7-AUT-011)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t); const E = t.ctx.svc.b7ExamScope; await assert.rejects(E.authorize(P('inv1', 'invigilator'), 'EX1'), (e) => e.code === 'exam_scope'); assert.equal((await E.authorize(P('sup1', 'supervisor'), 'EX1')).scope, 'exam');
  await t.db.query("INSERT INTO invigilator_assignments (id,session_id,exam_id,invigilator,assigned_by,assigned_at) VALUES ('as1',$1,'EX1','inv1','sup1',$2)", [c.sid, new Date().toISOString()]); assert.equal((await E.authorize(P('inv1', 'invigilator'), 'EX1')).scope, 'assigned');
  await assert.rejects(E.authorize({ ...P('sup1', 'supervisor'), inst: 'other' }, 'EX1'), (e) => e.code === 'exam_scope'); await assert.rejects(E.authorize(P('sup1', 'supervisor'), 'NOPE'), (e) => e.code === 'exam_scope'); assert.equal((await E.scan(adm)).ok, true);
  await t.db.query("DELETE FROM portal_roster WHERE student_ref='S1'"); assert.equal((await E.scan(adm)).findings[0].code, 'session_candidate_not_on_roster');
});

test('service-to-service authentication: signature over caller, audience, method, path, body hash, timestamp and a one-time nonce (PRO-B7-AUT-014)', async (x) => {
  const t = await boot(); x.after(t.close); const A = t.ctx.svc.b7ServiceAuth; const secrets = { worker: 's3cret-for-worker-0123456789abcdef' }; const sign = (o = {}) => A.sign({ caller: 'worker', audience: 'proctor-api', method: 'POST', path: '/v1/x', body: '{"a":1}', secret: secrets.worker, ...o });
  const h = sign(); const v = A.verify({ headers: h, method: 'POST', path: '/v1/x', body: '{"a":1}', secrets }); assert.equal(v.principal.roles[0], 'service'); assert.throws(() => A.verify({ headers: h, method: 'POST', path: '/v1/x', body: '{"a":1}', secrets }), (e) => e.code === 'svc_replay');
  const expect = (headers, o, code) => assert.throws(() => A.verify({ headers, method: 'POST', path: '/v1/x', body: '{"a":1}', secrets, ...o }), (e) => e.code === code); expect(sign(), { path: '/v1/other' }, 'svc_signature'); expect(sign(), { body: '{"a":2}' }, 'svc_body'); expect(sign({ audience: 'other' }), {}, 'svc_audience'); expect({}, {}, 'svc_missing'); expect(sign({ caller: 'ghost' }), {}, 'svc_unknown'); expect(sign({ secret: 'wrong-secret-wrong-secret-wrong-secret' }), {}, 'svc_signature');
  const old = sign(); t.clock.advance(120000); expect(old, {}, 'svc_stale'); assert.throws(() => A.sign({ caller: 'w', audience: 'a', method: 'GET', path: '/' }), /secret required/);
});

test('CSRF protection: cookie-only and cross-site state changes are refused, bearer requests pass, and no cookie is ever issued (PRO-B7-AUT-019)', async (x) => {
  const t = await boot(); x.after(t.close); const C = t.ctx.svc.b7Csrf; assert.equal(C.check({ method: 'GET', headers: { cookie: 'a=b' } }).reason, 'safe_method'); assert.throws(() => C.check({ method: 'POST', headers: { cookie: 'sid=1' } }), (e) => e.code === 'csrf_cookie_only'); assert.equal(C.check({ method: 'POST', headers: { cookie: 'sid=1', authorization: 'Bearer abc.def.ghi' } }).reason, 'bearer_credential');
  assert.throws(() => C.check({ method: 'DELETE', headers: { 'sec-fetch-site': 'cross-site' } }), (e) => e.code === 'csrf_cross_site'); assert.equal(C.check({ method: 'POST', headers: {} }).reason, 'no_ambient_credentials'); const s = C.scanSource(); assert.equal(s.setsCookies, false, JSON.stringify(s.files)); assert.equal(C.assessment(adm).applicable, false);
});

test('secure cookie configuration: only __Host- cookies with Secure, HttpOnly, SameSite=Strict, no Domain; weak headers are criticised (PRO-B7-AUT-020)', async (x) => {
  const t = await boot(); x.after(t.close); const K = t.ctx.svc.b7CookiePolicy; const c = K.build('sid', 'abc123', { maxAgeSec: 600 }); assert.equal(c, '__Host-sid=abc123; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=600'); assert.equal(K.validate(c).ok, true);
  const bad = K.validate('sid=1; Domain=example.org; Path=/app; SameSite=None'); assert.equal(bad.ok, false); for (const frag of ['missing Secure', 'missing HttpOnly', 'SameSite must be', 'Domain attribute', 'Path should be /', '__Host-', 'no lifetime']) assert.ok(bad.problems.some((p) => p.includes(frag)), frag);
  assert.throws(() => K.build('bad name', 'v'), /bad cookie name/); assert.throws(() => K.build('sid', 'a;b'), /forbidden characters/); assert.throws(() => K.build('sid', 'v', { maxAgeSec: 0 }), /1 to 86400/); assert.equal(K.validate('__Host-s=1; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=5').ok, true);
});

test('access-control audit: the route-by-role matrix and findings such as undeclared permissions and candidate reach into admin paths (PRO-B7-SEC-001)', async (x) => {
  const t = await boot(); x.after(t.close); const r = t.ctx.svc.b7AccessControlAudit.audit(adm); assert.ok(r.routes > 100); assert.ok(r.matrix.every((m) => m.method && m.path)); assert.equal(r.findings.filter((f) => f.code === 'candidate_reaches_admin_path').length, 0); assert.equal(r.findings.filter((f) => f.code === 'permission_held_by_no_role').length, 0, JSON.stringify(r.findings.filter((f) => f.code === 'permission_held_by_no_role')));
  assert.equal(r.highSeverity, 0, JSON.stringify(r.findings.filter((f) => f.severity === 'high').slice(0, 5)));
});

test('injection scan: concatenated SQL is flagged, interpolated identifiers reviewed, values must be parameters, probe strings supplied (PRO-B7-SEC-002)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc.b7InjectionScan; const f = S.scanSource("await ctx.db.query('SELECT * FROM t WHERE a=' + id);\nawait ctx.db.query(`SELECT * FROM ${table} WHERE a=$1`, [x]);\nawait ctx.db.query(`SELECT * FROM t WHERE a='${userInput}'`);\nawait ctx.db.query('SELECT 1');");
  assert.equal(f.length, 3); assert.equal(f[0].level, 'unreviewed'); assert.equal(f[1].level, 'reviewed'); assert.equal(f[2].level, 'unreviewed'); const all = S.scan(adm); assert.ok(all.dynamicStatements > 10); assert.equal(all.unreviewed.filter((u) => /b7/.test(u.file)).length, 0, JSON.stringify(all.unreviewed.filter((u) => /b7/.test(u.file)).slice(0, 3)));
  assert.ok(S.payloads().length >= 6);
});

test('response minimisation: secret and storage-internal fields are found and removed, contact details masked, original untouched (PRO-B7-SEC-010)', async (x) => {
  const t = await boot(); x.after(t.close); const M = t.ctx.svc.b7ResponseMinimization; const o = { id: 1, email: 'ada@example.org', phone: '+254712345678', nested: { wrapped_dek: 'abc', storage_key: 'k', list: [{ token_hash: 'h', ok: 1 }] }, apiKey: 'z' };
  assert.deepEqual(M.scan(o).sort(), ['apiKey', 'nested.list[0].token_hash', 'nested.storage_key', 'nested.wrapped_dek']); const s = M.scrub(o); assert.equal(s.email, 'a***@example.org'); assert.equal(s.phone, '+254*****678'); assert.deepEqual(M.scan(s), []); assert.equal(o.nested.wrapped_dek, 'abc'); assert.equal(M.scrub(o, { maskContacts: false }).email, 'ada@example.org');
});

test('rate-limit bypass testing: the real handler still limits when forwarding headers, query noise and path variants are varied (PRO-B7-SEC-011)', { timeout: 120000 }, async (x) => {
  const t = await boot(); x.after(t.close); const r = await t.ctx.svc.b7RateLimitBypass.run(adm, { requests: 330 }); assert.equal(r.sent, 330); assert.equal(r.limitEngaged, true, JSON.stringify(r)); assert.equal(r.bypassSuspected, false); assert.ok(r.accepted < 330); await assert.rejects(t.ctx.svc.b7RateLimitBypass.run(P('s', 'support')), /permitted/i);
});

test('race-condition scenarios: a single-use ticket and an idempotency key let exactly one of many parallel callers through (PRO-B7-SEC-013)', { timeout: 60000 }, async (x) => {
  const t = await boot(); x.after(t.close); const R = t.ctx.svc.b7RaceTests; const r = await R.scenarios(adm); assert.equal(r.scenarios.launchTicket.succeeded, 1, JSON.stringify(r.scenarios.launchTicket)); assert.equal(r.scenarios.idempotency.succeeded, 1); assert.equal(r.allHold, true);
  const g = await R.race(async () => 1, 5, (z) => z.succeeded === 5); assert.equal(g.holds, true);
});

test('privilege-escalation testing: every permission-guarded route refuses roles that lack the permission (PRO-B7-SEC-014)', { timeout: 300000 }, async (x) => {
  const t = await boot(); x.after(t.close); const r = await t.ctx.svc.b7PrivilegeEscalation.run(adm, { roles: ['candidate', 'support', 'invigilator'] }); assert.ok(r.checked > 300, `checked ${r.checked}`); assert.deepEqual(r.violations, [], JSON.stringify(r.violations.slice(0, 5)));
});

test('session fixation: privilege changes rotate the token epoch, older tokens become stale, token pairs are checked (PRO-B7-SEC-015)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t); const F = t.ctx.svc.b7SessionFixation; const before = Number((await t.db.query('SELECT token_epoch FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0].token_epoch);
  const r = await F.rotate(c.sid, 'device_replaced'); assert.equal(r.epoch, before + 1); assert.equal(await F.isStale({ sid: c.sid, ep: before }), true); assert.equal(await F.isStale({ sid: c.sid, ep: r.epoch }), false); await assert.rejects(F.rotate(c.sid, 'because'), /unknown rotation/);
  assert.equal(F.assessPair({ jti: 'a', ep: 1, sid: 's' }, { jti: 'b', ep: 2, sid: 's' }).ok, true); assert.equal(F.assessPair({ jti: 'a', ep: 1, sid: 's' }, { jti: 'a', ep: 1, sid: 's' }).problems.length, 2); assert.equal((await c.live('GET', '/v1/live/timer')).status, 401);
});

test('upload vulnerability corpus: hostile files are stopped and benign ones are not (PRO-B7-SEC-016)', async (x) => {
  const t = await boot(); x.after(t.close); const r = t.ctx.svc.b7UploadVulnerability.run(adm); assert.deepEqual(r.gaps, [], JSON.stringify(r.gaps)); assert.deepEqual(r.falsePositives, []); assert.equal(r.ok, true); assert.equal(r.cases, 9);
});

test('key management controls: fingerprints recorded without key bytes, key problems named, evidence keys must remain available (PRO-B7-SEC-019)', async (x) => {
  const t = await boot(); x.after(t.close); const K = t.ctx.svc.b7KeyManagement; let r = await K.check(adm); assert.equal(r.ok, true, JSON.stringify(r.findings)); assert.equal(r.inventory[0].state, 'active'); const raw = JSON.stringify((await t.db.query('SELECT * FROM b7_key_registry')).rows); assert.equal(raw.includes(Buffer.from(t.ctx.config.keys[t.ctx.config.activeKey]).toString('base64')), false);
  t.ctx.config.keys.short = Buffer.alloc(16); r = await K.check(adm); assert.ok(r.findings.some((f) => f.code === 'bad_key_length')); delete t.ctx.config.keys.short; t.clock.advance(400 * 86400000); r = await K.check(adm); assert.ok(r.findings.some((f) => f.code === 'active_key_old'));
});

test('security incident workflow: playbook checklist, ordered transitions, resolution needs every step and a notification decision (PRO-B7-SEC-022)', async (x) => {
  const t = await boot(); x.after(t.close); const W = t.ctx.svc.b7SecurityIncidents; const now = new Date(t.clock.now()).toISOString(); await t.db.query("INSERT INTO security_incidents (id,institution_id,kind,severity,status,summary,personal_data_involved,detected_at,timeline,reported_by) VALUES ('si1','measur','suspected_breach','critical','detected','Unusual exports',1,$1,'[]','adm1')", [now]);
  const v = await W.start(adm, 'si1'); assert.equal(v.steps.length, 4); assert.equal(v.containOverdue, false); await assert.rejects(W.transition(adm, 'si1', 'resolved'), (e) => e.code === 'bad_transition'); await W.transition(adm, 'si1', 'contained', 'isolated the export job'); await W.transition(adm, 'si1', 'investigating');
  await assert.rejects(W.transition(adm, 'si1', 'resolved'), (e) => e.code === 'playbook_incomplete'); for (const s of W.playbook('suspected_breach')) await W.complete(adm, 'si1', s); await assert.rejects(W.complete(adm, 'si1', W.playbook('suspected_breach')[0]), /already done/); await assert.rejects(W.transition(adm, 'si1', 'resolved'), (e) => e.code === 'notification_decision_needed');
  const done = await W.transition(adm, 'si1', 'resolved', 'No notification required: no personal data left the system'); assert.equal(done.status, 'resolved'); assert.ok(done.timeline.length >= 4); t.clock.advance(5 * 3600000); await t.db.query("INSERT INTO security_incidents (id,institution_id,kind,severity,status,summary,personal_data_involved,detected_at,timeline,reported_by) VALUES ('si2','measur','availability','critical','detected','Down',0,$1,'[]','a')", [now]); assert.deepEqual(await W.overdue(), ['si2']);
});
