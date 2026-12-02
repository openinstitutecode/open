import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { boot, seedExam, startCandidate } from './helpers.js';

const mfa = { amr: ['mfa'] };
const P = (u = 'adm1', role = 'admin') => ({ userRef: u, roles: [role], inst: 'measur', mfa: true });
const rig = async (x) => { const t = await boot(); x.after(t.close); return { t, S: t.ctx.svc, adm: t.jwt('adm1', 'admin', mfa) }; };
const failed = (r) => (r.checks || r.steps || []).filter((c) => !c.ok);

test('connection sizing arithmetic and measurement; profiling ranks hot operations; permissions enforced (PRO-B6-PERF-002, PERF-005)', async (x) => {
  const { t, S, adm } = await rig(x);
  const z = S.b6ConnectionSizing.size({ peakRps: 200, dbMsPerRequest: 5, headroom: 1.5, serverMaxConnections: 100, instances: 2 }); assert.equal(z.averageBusyConnections, 1); assert.equal(z.recommendedPoolPerInstance, 2); assert.equal(z.limitedByServer, false);
  const big = S.b6ConnectionSizing.size({ peakRps: 4000, dbMsPerRequest: 40, serverMaxConnections: 100, instances: 2 }); assert.equal(big.limitedByServer, true); assert.equal(big.recommendedPoolPerInstance, 45); assert.match(big.warning, /pooler/); assert.throws(() => S.b6ConnectionSizing.size({ peakRps: 0, dbMsPerRequest: 1 }), /positive/);
  const m = await S.b6ConnectionSizing.measure(P(), { peakRps: 50, samples: 30 }); assert.ok(m.perQuery.heartbeat.count === 30 && m.sizing.recommendedPoolPerInstance >= 2); assert.equal(m.measuredOn, 'sqlite');
  const pr = await S.b6Profiler.scenario(P(), { iterations: 30 }); assert.equal(pr.ranked.length, 4); assert.ok(pr.ranked[0].cpuMsPerCall >= pr.ranked[3].cpuMsPerCall); assert.ok(pr.ranked.every((r) => r.wallMsPerCall >= 0));
  assert.equal((await t.api('POST', '/v1/admin/b6/perf/profile', { token: t.jwt('c1', 'candidate', { student_ref: 'c1' }), body: { iterations: 5 } })).status, 403); assert.equal((await t.api('POST', '/v1/admin/b6/perf/connection-sizing', { token: adm, body: { samples: 10 } })).status, 200);
});

test('upload throughput, media signalling load and AI intake capacity run end to end and say what they did not measure (PRO-B6-PERF-006, PERF-007, PERF-008)', async (x) => {
  const { S } = await rig(x);
  const up = await S.b6UploadThroughput.run(P(), { candidates: 3, mbEach: 1, concurrency: 3 }); assert.equal(up.write.errors + up.readVerify.errors, 0); assert.ok(up.write.mbPerSec > 0 && up.readVerify.mbPerSec > 0); assert.match(up.excludes, /network/); await assert.rejects(S.b6UploadThroughput.run(P(), { candidates: 100, mbEach: 100 }), /capped/);
  const md = await S.b6MediaLoad.run(P(), { rooms: 12, viewersPerRoom: 2, messagesPerViewer: 5, concurrency: 4 }); assert.equal(md.relayCapacityMeasured, false); assert.equal(md.signals.count, 120); assert.equal(md.signals.errors, 0); assert.equal(md.teardown.errors, 0); assert.ok(['ok', 'high', 'saturated'].includes(md.capacityAtPeak.level));
  const ai = await S.b6AiIntakeCapacity.run(P(), { sessions: 5, eventsPerSession: 8, concurrency: 4 }); assert.equal(ai.events, 40); assert.equal(ai.errors, 0, JSON.stringify(ai.errorKinds)); assert.equal(ai.serverSideInferenceMeasured, false); assert.equal(ai.metricsRecorded, 40);
});

test('dashboard load, index effect, bounded memory, connection leaks (PRO-B6-PERF-009, PERF-010, PERF-011, PERF-012)', async (x) => {
  const { S } = await rig(x);
  const d = await S.b6DashboardLoad.run(P(), { sessions: 60, invigilators: 4, rounds: 2 }); assert.equal(d.errors, 0, JSON.stringify(d.errorKinds)); assert.equal(d.polls, 8); assert.ok(d.summaryLatencyMs.p95 !== null);
  const ix = await S.b6IndexPerformance.run(P(), { rows: 4000, sessions: 40, repeats: 8 }); assert.ok(ix.cases[0].speedup >= 1.5, JSON.stringify(ix.cases[0])); assert.deepEqual(ix.cases[0].indexesDropped, ['idx_events_type']); assert.ok(ix.cases[0].rows >= 3000);
  const bm = await S.b6BoundedMemory.run(P(), { rounds: 3, perRound: 600 }); assert.ok(bm.checks.every((c) => c.ok), JSON.stringify(bm.checks.filter((c) => !c.ok)));
  const cl = await S.b6ConnectionLeak.run(P(), { iterations: 60 }); assert.ok(cl.checks.every((c) => c.ok), JSON.stringify(cl.checks.filter((c) => !c.ok)));
});

test('two instances over one database: stateless scaling and shared-state consistency (PRO-B6-PERF-013, PERF-014)', async (x) => {
  const { S } = await rig(x); const a = await S.b6StatelessScaling.run(P()); assert.ok(a.checks.every((c) => c.ok), JSON.stringify(a.checks.filter((c) => !c.ok))); assert.ok(a.notes.some((n) => /per instance/.test(n)));
  const b = await S.b6SharedState.run(P(), { jobs: 12 }); assert.ok(b.checks.every((c) => c.ok), JSON.stringify(b.checks.filter((c) => !c.ok)));
});

test('cache correctness and failure-under-load hold their guarantees (PRO-B6-PERF-015, PERF-019)', async (x) => {
  const { S } = await rig(x); const c = await S.b6CacheCorrectness.run(P()); assert.ok(c.checks.every((k) => k.ok), JSON.stringify(c.checks.filter((k) => !k.ok)));
  const f = await S.b6FailureUnderLoad.run(P(), { sessions: 12, failurePct: 15, concurrency: 6 }); assert.ok(f.checks.every((k) => k.ok), JSON.stringify(f.checks.filter((k) => !k.ok))); assert.ok(f.failedUnderLoad > 0, 'faults were really injected'); await assert.rejects(S.b6FailureUnderLoad.run(P(), { failurePct: 90 }), /0-50/);
});

test('capacity report labels every figure by what it can support; soak runs in slices (PRO-B6-PERF-020, QA-023)', async (x) => {
  const { t, S, adm } = await rig(x); const soak = await S.b6QaLoadSoak.run(P(), { seconds: 2, slices: 2, sessions: 10, concurrency: 4 }); assert.equal(soak.slices.length, 2); assert.ok(soak.slices.every((s) => s.errors === 0 && s.ops > 0)); await assert.rejects(S.b6QaLoadSoak.run(P(), { seconds: 0 }), /seconds/);
  await S.b6DashboardLoad.run(P(), { sessions: 20, invigilators: 2, rounds: 1 }); const r = await t.api('GET', '/v1/admin/b6/perf/report', { token: adm }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.capacityGradeResults, 0); assert.match(r.body.statement, /No capacity-grade/); assert.ok(r.body.sections.every((s) => /indicative/.test(s.basis))); assert.ok(r.body.notRunInWindow.includes('upload_throughput')); assert.ok(r.body.sections.find((s) => s.kind === 'dashboard_load').headline.p95Ms >= 0);
});

test('duplicate submission, evidence integrity, retention and deletion scenarios hold (PRO-B6-QA-007, QA-008, QA-009)', async (x) => {
  const { t, S } = await rig(x); for (const [name, r] of [['duplicate', await S.b6QaDuplicateSubmission.scenario(P(), { callers: 6 })], ['integrity', await S.b6QaEvidenceIntegrity.scenario(P())], ['retention', await S.b6QaRetention.scenario(P())]]) assert.ok(r.ok, `${name}: ${JSON.stringify(failed(r))}`);
  await seedExam(t); const c = await startCandidate(t); await S.submission.finalize(c.sid, 'candidate'); assert.equal((await S.b6QaDuplicateSubmission.verify()).ok, true); await assert.rejects(t.db.query("UPDATE proctoring_sessions SET state='submitted' WHERE id=$1", [c.sid]), /illegal session transition/, 'the database itself refuses a state the history does not allow');
  assert.equal((await S.b6QaRetention.verify()).ok, true);
});

test('incident and appeal workflows replay cleanly from history and flag illegal sequences (PRO-B6-QA-010, QA-011)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; await seedExam(t); const c = await startCandidate(t); const integ = await t.ctx.record(c.sid, { type: 'integrity_failure', payload: {} });
  const sup = t.jwt('sup1', 'supervisor', mfa), rev = t.jwt('rev1', 'reviewer', mfa), eo = t.jwt('eo1', 'exam_officer', mfa), eo2 = t.jwt('eo2', 'exam_officer', mfa); const iid = (await t.api('POST', '/v1/incidents', { token: sup, body: { sessionId: c.sid, summary: 'Left the exam window briefly', eventIds: [integ.id] } })).body.id;
  await t.api('POST', `/v1/incidents/${iid}/request-explanation`, { token: eo, body: { hours: 72 } }); await t.api('POST', `/v1/incidents/${iid}/explanation`, { token: c.tok, body: { text: 'A notification popped up and I clicked away by accident.' } }); await t.api('POST', `/v1/incidents/${iid}/finding`, { token: rev, body: { finding: 'substantiated', rationale: 'Focus left the window; explanation considered and not accepted.' } });
  await t.api('POST', `/v1/incidents/${iid}/decision`, { token: eo, body: { consequence: 'none', rationale: 'Brief and accidental; recommend no action by the authority.' } }); await t.api('POST', `/v1/incidents/${iid}/appeal`, { token: c.tok, body: { grounds: 'I disagree that this finding was substantiated at all.' } });
  const mid = await S.b6QaAppealWorkflow.verify(); assert.equal(mid.ok, true, JSON.stringify(mid.findings)); await t.api('POST', `/v1/incidents/${iid}/appeal-decision`, { token: eo2, body: { outcome: 'upheld', rationale: 'Reviewed independently; the finding is overturned.' } });
  const inc = await S.b6QaIncidentWorkflow.verify(); assert.equal(inc.ok, true, JSON.stringify(inc.findings)); assert.equal((await S.b6QaAppealWorkflow.verify()).ok, true);
  const now = new Date(t.clock.now() + 1000).toISOString(); await t.db.query("INSERT INTO proctoring_incident_reviews (id,incident_id,kind,actor,actor_role,outcome,rationale,created_at) VALUES ('bad1',$1,'status','x','admin','open',null,$2)", [iid, now]); await t.db.query("INSERT INTO proctoring_incident_reviews (id,incident_id,kind,actor,actor_role,outcome,rationale,created_at) VALUES ('bad2',$1,'appeal_outcome','eo1','exam_officer','dismissed','x',$2)", [iid, now]);
  const bad = await S.b6QaIncidentWorkflow.verify(); assert.ok(bad.findings.some((f) => f.kind === 'illegal_transition' || f.kind === 'status_differs_from_history')); const bad2 = await S.b6QaAppealWorkflow.verify(); assert.ok(bad2.findings.some((f) => f.kind === 'appeal_outcome_without_rationale') && bad2.findings.some((f) => f.kind === 'appeal_decided_by_original_decider'));
});

test('media interruption, AI outage and integration outage scenarios hold (PRO-B6-QA-015, QA-016, QA-017)', async (x) => {
  const { S } = await rig(x); const m = await S.b6QaMediaInterruption.scenario(P()); assert.ok(m.ok, JSON.stringify(failed(m)));
  const a = await S.b6QaAiOutage.scenario(P()); assert.ok(a.ok, JSON.stringify(failed(a)));
  const i = await S.b6QaIntegrationOutage.scenario(P()); assert.ok(i.ok, JSON.stringify(failed(i)));
});

test('database recovery, security regression, accessibility, browser matrix, failure classification and browser runner (PRO-B6-QA-018, QA-026, QA-020, QA-021, QA-032, QA-019)', async (x) => {
  const { t, S, adm } = await rig(x);
  const db = await S.b6QaDatabaseRecovery.run(P()); assert.equal(db.outage.ok, true); assert.ok(db.postRecovery.steps.length >= 6);
  const sec = await S.b6QaSecurityRegression.run(P()); assert.equal(sec.ok, true, JSON.stringify(sec.failed)); assert.ok(sec.total >= 17);
  assert.equal((await S.b6QaAccessibility.run()).ok, true); const bad = S.b6QaAccessibility.checkHtml('<html><body><input id="q"><img src="a"><button></button></body></html>'); assert.ok(['html_lang', 'form_label', 'img_alt', 'button_name', 'landmark_main'].every((r) => bad.some((f) => f.rule === r)));
  const mx = await S.b6QaBrowserMatrix.run(P()); assert.equal(mx.ok, true, JSON.stringify(mx.results.filter((r) => !r.ok))); assert.ok(mx.results.length >= 6);
  const out = ['TAP version 13', 'not ok 1 - login works', '  ---', "  error: 'expected 200 got 500'", '  ...', 'not ok 2 - video call', "  error: \"Cannot find package 'playwright'\"", 'not ok 3 - portal sync', '  error: connect ECONNREFUSED 10.0.0.9:443', 'not ok 4 - slow thing', '  error: test timed out after 5000ms', 'ok 5 - fine', '# pass 1', '# fail 4'].join('\n');
  const cl = S.b6QaFailureClassification.classifyRun(out); assert.deepEqual(cl.byClass, { code_defect: 1, environment_limitation: 1, external_dependency: 1, timing_flake: 1 }); assert.equal(cl.mustFix[0].test, 'login works'); assert.equal(cl.failed, 4);
  assert.equal((await t.api('POST', '/v1/admin/b6/qa/classify-failures', { token: adm, body: { output: out } })).body.ignorableHere.length, 2);
  const w = await S.b6QaBrowserWorkflow.run(P(), {}); assert.equal(w.ran, false); assert.ok(w.reason.length >= 1); assert.equal(w.ok, null, 'not run is never reported as passed'); assert.equal((await S.b6QaBrowserWorkflow.available()).playwright, false);
  assert.ok((await t.db.query("SELECT COUNT(*) AS n FROM b5_check_runs WHERE kind='qa.browser_workflow'")).rows[0].n >= 1);
});
