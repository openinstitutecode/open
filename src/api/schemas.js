// Request/response contracts for the routes a portal or client implements against (PRO-INTG-001). The same objects drive runtime validation
// (api/server.js) and the OpenAPI document (GET /v1/integration/contract), so the documentation cannot drift from behaviour.
const S = { str: { type: 'string' }, int: { type: 'integer' }, num: { type: 'number' }, bool: { type: 'boolean' }, iso: { type: 'string', format: 'date-time' }, obj: { type: 'object' } };
const o = (properties, required = [], extra = {}) => ({ type: 'object', properties, required, ...extra });
const arr = (items) => ({ type: 'array', items });
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });

export const COMPONENTS = {
  Exam: o({ examId: S.str, title: S.str, opensAt: S.iso, closesAt: S.iso, durationMinutes: { type: 'integer', minimum: 1 }, profile: S.str, departmentRef: S.str, courseRef: S.str, attemptLimit: { type: 'integer', minimum: 1 }, status: { type: 'string', enum: ['scheduled', 'open', 'closed', 'cancelled'] }, questionRefs: arr(S.str) }, ['examId', 'title', 'opensAt', 'closesAt', 'durationMinutes']),
  RosterEntry: o({ studentRef: S.str, enrolmentStatus: { type: 'string', enum: ['enrolled', 'withdrawn', 'deferred', 'suspended'] } }, ['studentRef']),
  Problem: o({ error: o({ code: S.str, message: S.str, details: S.obj }, ['code', 'message']) }, ['error']),
  Answer: o({ questionRef: S.str, revision: S.int, answer: {} }, ['questionRef', 'revision']),
  Submission: o({ sessionId: S.str, examId: S.str, studentRef: S.str, state: S.str, receiptCode: S.str, answersHash: S.str, answerCount: S.int, submittedAt: S.iso, answers: arr(ref('Answer')) }, ['sessionId', 'answers', 'answersHash']),
  Policy: o({ level: S.str, scopeRef: S.str, name: S.str, settings: S.obj, lockedKeys: arr(S.str), approvedExceptions: arr(S.str), changeNote: S.str, expectedVersion: S.int }, ['level', 'scopeRef', 'settings']),
  WebhookEnvelope: o({ id: S.str, version: S.int, type: S.str }, ['id', 'version', 'type']),
};

export const SCHEMAS = {
  'POST /v1/sync/exams': { summary: 'Create or update an examination (push mode)', body: ref('Exam'), response: o({ examId: S.str, created: S.bool }) },
  'POST /v1/sync/exams/:examId/roster': { summary: 'Replace the roster of eligible candidates (opaque references only)', body: o({ entries: arr(ref('RosterEntry')) }, ['entries']), response: o({ synced: S.int }) },
  'GET /v1/sessions/:id/submission': { summary: 'Final answers of a submitted session with the hash and receipt the candidate saw', response: ref('Submission') },
  'GET /v1/exams/:examId/submissions': { summary: 'Submitted sessions of an exam; use ?since=<ISO time> to page', response: o({ submissions: arr(ref('Submission')) }) },
  'POST /v1/webhooks/portal': { summary: 'Signed events from the portal: exam.cancelled, session.extension', body: o({ type: { type: 'string', enum: ['exam.cancelled', 'session.extension'] }, examId: S.str, sessionId: S.str, minutes: S.int, reason: S.str, authorityRef: S.str }, ['type']) },
  'PUT /v1/policies': { summary: 'Save a policy version', body: ref('Policy') },
  'POST /v1/policies/preview': { summary: 'Dry-run a policy change; nothing is saved', body: ref('Policy') },
  'POST /v1/exams/:examId/enter': { summary: 'Candidate enters the waiting room', body: o({}) },
  'PUT /v1/live/answers': { summary: 'Autosave one answer revision', body: o({ questionRef: S.str, answer: {}, revision: { type: 'integer', minimum: 1 }, idempotencyKey: S.str, clientTs: {} }, ['questionRef', 'revision']), response: o({ saved: S.bool, duplicate: S.bool, revision: S.int }) },
  'POST /v1/live/heartbeat': { summary: 'Heartbeat (every ~10 s)', body: o({ counter: S.int, uplinkKbps: S.num }) },
  'POST /v1/live/events': { summary: 'Batch of client events (offline-safe, idempotent on clientKey)', body: o({ events: { type: 'array', items: o({ type: S.str, payload: S.obj, clientKey: S.str, clientTs: {} }, ['type']), maxItems: 200 } }, ['events']) },
  'POST /v1/pair/redeem': { summary: 'Phone redeems a pairing token', body: o({ token: S.str, label: S.str, traits: S.obj }, ['token']) },
  'POST /v1/mfa/confirm': { summary: 'Confirm TOTP enrolment', body: o({ code: { type: 'string', pattern: '^[0-9]{6}$' } }, ['code']) },
  'POST /v1/mfa/upgrade': { summary: 'Exchange a TOTP code for an MFA token (shared-secret mode)', body: o({ code: { type: 'string', pattern: '^[0-9]{6}$' } }, ['code']) },
  'POST /v1/mfa/verify': { summary: 'Portal login: verify a user TOTP code (service role)', body: o({ userRef: S.str, code: { type: 'string', pattern: '^[0-9]{6}$' } }, ['userRef', 'code']) },
  'POST /v1/sessions/:id/message': { summary: 'Send a templated message to a candidate', body: o({ templateKey: S.str, addition: S.str }, ['templateKey']) },
  'POST /v1/sessions/:id/notes': { summary: 'Invigilator note', body: o({ body: S.str, visibility: { type: 'string', enum: ['private', 'staff'] } }, ['body']) },
  'POST /v1/incidents': { summary: 'Open a review case', body: o({ sessionId: S.str, summary: S.str, eventIds: arr(S.str), alertIds: arr(S.str), evidenceIds: arr(S.str) }, ['sessionId', 'summary']) },
  'POST /v1/alerts/:aid/dispose': { summary: 'Disposition of an alert (human decision)', body: o({ disposition: S.str, note: S.str }, ['disposition']) },
  'POST /v1/policy-templates': { summary: 'Save a reusable partial policy', body: o({ name: S.str, settings: S.obj, description: S.str }, ['name', 'settings']) },
};

/** Small JSON-Schema subset: type, required, properties, items, enum, minimum, maximum, minLength, maxItems, pattern. Unknown keywords are ignored. */
export function validate(value, schema, path = 'body', components = COMPONENTS) {
  const errs = []; const walk = (v, sc, p) => {
    if (sc.$ref) sc = components[sc.$ref.split('/').pop()];
    if (!sc || (!sc.type && !sc.enum)) return;
    const t = Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v; const want = sc.type;
    if (want && !(want === t || (want === 'integer' && Number.isInteger(v)) || (want === 'number' && t === 'number'))) { errs.push(`${p} must be ${want}`); return; }
    if (sc.enum && !sc.enum.includes(v)) errs.push(`${p} must be one of ${sc.enum.join(', ')}`);
    if (t === 'string') { if (sc.minLength && v.length < sc.minLength) errs.push(`${p} is too short`); if (sc.pattern && !new RegExp(sc.pattern).test(v)) errs.push(`${p} has the wrong format`); }
    if (t === 'number') { if (sc.minimum !== undefined && v < sc.minimum) errs.push(`${p} must be at least ${sc.minimum}`); if (sc.maximum !== undefined && v > sc.maximum) errs.push(`${p} must be at most ${sc.maximum}`); }
    if (t === 'array') { if (sc.maxItems !== undefined && v.length > sc.maxItems) errs.push(`${p} has too many items`); if (sc.items) v.forEach((x, i) => walk(x, sc.items, `${p}[${i}]`)); }
    if (t === 'object' && sc.type === 'object') { for (const k of sc.required || []) if (v[k] === undefined || v[k] === null) errs.push(`${p}.${k} is required`); for (const [k, s2] of Object.entries(sc.properties || {})) if (v[k] !== undefined && v[k] !== null) walk(v[k], s2, `${p}.${k}`); }
  }; walk(value, schema, path); return errs;
}
