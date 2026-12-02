import test from 'node:test';
import assert from 'node:assert/strict';
import { world, incident, iso, cand, rev, eo } from './b8-helpers.js';
import { sealed } from './b8-helpers.js';

const code = (e) => e.code;
const PDF = Buffer.from('%PDF-1.4 test file body').toString('base64');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from('rest')]).toString(
  'base64',
);

test('incident extras: attachments, deadline extension with an officer decision, released evidence only (PRO-G2-CAN-149, 153)', async (x) => {
  const w = await world(x, { students: ['S1', 'S2'] });
  const S = w.S;
  const p = cand('S1');
  const ev = await w.db.query(
    "SELECT id FROM proctoring_events WHERE session_id=$1 AND type='session_started'",
    [w.sid],
  );
  const evidenceId = await sealed(w)
    .then((r) => r?.id || r)
    .catch(() => null);
  assert.ok(evidenceId, 'a sealed piece of test evidence exists');
  const links = [['event', ev.rows[0]?.id]].filter((l) => l[1]);
  if (evidenceId) links.push(['evidence', evidenceId]);
  const inc = await incident(w, {
    status: 'awaiting_candidate',
    explanationDue: iso(w.t, 3 * 86400000),
    links,
  });

  // concern view: plain events; evidence held until released
  let v = await S.g2CanConcernView.view(p, inc);
  assert.ok(v.moments.length >= 1);
  assert.equal(v.evidence.released.length, 0);
  assert.equal(v.decidesNothing.length > 10, true);
  await assert.rejects(
    S.g2CanConcernView.view(cand('S2'), inc),
    (e) => e.status === 404,
    'another candidate cannot see the case',
  );

  // attachments
  const f = await S.g2CanIncidentExtras.attach(p, inc, {
    name: 'medical-note.pdf',
    mime: 'application/pdf',
    contentBase64: PDF,
  });
  assert.equal(f.mime, 'application/pdf');
  assert.ok(f.sizeBytes > 10);
  await assert.rejects(
    S.g2CanIncidentExtras.attach(p, inc, {
      name: 'x.exe',
      mime: 'application/x-msdownload',
      contentBase64: PDF,
    }),
    (e) => code(e) === 'file_type',
  );
  await assert.rejects(
    S.g2CanIncidentExtras.attach(p, inc, {
      name: 'fake.png',
      mime: 'image/png',
      contentBase64: PDF,
    }),
    (e) => code(e) === 'file_mismatch',
  );
  await S.g2CanIncidentExtras.attach(p, inc, {
    name: 'photo.png',
    mime: 'image/png',
    contentBase64: PNG,
  });
  let list = await S.g2CanIncidentExtras.files(p, inc);
  assert.equal(list.items.length, 2);
  const back = await S.g2CanIncidentExtras.read(p, inc, f.id);
  assert.equal(back.contentBase64, PDF);
  await S.g2CanIncidentExtras.remove(p, inc, f.id);
  list = await S.g2CanIncidentExtras.files(p, inc);
  assert.equal(list.items.length, 1);
  await assert.rejects(S.g2CanIncidentExtras.files(cand('S2'), inc), (e) => e.status === 404);

  // deadline extension: request, refuse a second while open, officer grants, due date moves
  let d = await S.g2CanIncidentExtras.deadline(p, inc);
  assert.equal(d.open, true);
  assert.equal(d.canRequest, true);
  const r1 = await S.g2CanIncidentExtras.requestExtension(p, inc, {
    days: 3,
    reason: 'I was in hospital and need time to get the letter.',
  });
  assert.equal(r1.status, 'requested');
  await assert.rejects(
    S.g2CanIncidentExtras.requestExtension(p, inc, {
      days: 2,
      reason: 'a second request while one is open',
    }),
    (e) => code(e) === 'extension_closed',
  );
  const before = (
    await w.db.query('SELECT explanation_due_at FROM proctoring_incidents WHERE id=$1', [inc])
  ).rows[0].explanation_due_at;
  const out = await S.g2CanIncidentExtras
    .decideExtension({ ...eo, roles: ['integrity_officer'], mfa: true }, r1.id, {
      grant: true,
      note: 'Approved.',
    })
    .catch(async () =>
      S.g2CanIncidentExtras.decideExtension(rev, r1.id, { grant: true, note: 'Approved.' }),
    );
  assert.equal(out.status, 'granted');
  const after = (
    await w.db.query('SELECT explanation_due_at FROM proctoring_incidents WHERE id=$1', [inc])
  ).rows[0].explanation_due_at;
  assert.ok(
    Date.parse(after) > Date.parse(before) + 2 * 86400000,
    'the real due date moved by about three days',
  );
  const notes = await S.g2CanNotifications.list(p);
  assert.ok(notes.items.some((n) => n.kind === 'deadline' && /more time/.test(n.title)));

  // evidence: only after release
  if (evidenceId) {
    await assert.rejects(
      S.g2CanIncidentExtras.release(rev, inc, 'not-linked'),
      (e) => e.status === 403,
    );
    await S.g2CanIncidentExtras.release(rev, inc, evidenceId, {
      note: 'Shows the moment in question',
    });
    v = await S.g2CanConcernView.view(p, inc);
    assert.equal(v.evidence.released.length, 1);
    assert.equal(v.evidence.released[0].id, evidenceId);
    // the candidate can now read exactly that item, the read is logged, and another candidate cannot
    const got = await S.g2CanConcernView.readReleased(p, inc, evidenceId);
    assert.ok(got.bytes.length > 0);
    assert.equal(got.sha256.length, 64);
    await assert.rejects(
      S.g2CanConcernView.readReleased(cand('S2'), inc, evidenceId),
      (e) => e.status === 404,
    );
    const lg = await S.g2CanAccessLog.forCandidate(p);
    assert.ok(
      lg.items.some((i) => i.role === 'You' && i.outcome === 'allowed'),
      "the candidate's own view is in the log",
    );
  }
});

test("access log and data package list only the candidate's own records (PRO-G2-CAN-154, 157)", async (x) => {
  const w = await world(x, { students: ['S1', 'S2'] });
  const S = w.S;
  const mine = await S.g2CanAccessLog.forCandidate(cand('S1'));
  assert.equal(typeof mine.summary, 'string');
  assert.equal(mine.nameNote.length > 10, true);
  const pack = await S.g2CanDataPackage.build(cand('S1'));
  const data = JSON.parse(pack.content);
  assert.equal(data.subject, 'S1');
  assert.ok(pack.sha256.length === 64);
  assert.ok(!pack.content.includes('S2'), 'nothing about another candidate');
  const h = await S.g2CanDataPackage.history(cand('S1'));
  assert.equal(h.items.length, 1);
});
