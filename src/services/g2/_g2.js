// Shared helpers for Batch G2 candidate services. Everything the Batch 9 helpers offer, plus the few things these services all need.
export * from '../b9/_b9.js';
import { badRequest, conflict } from '../b9/_b9.js';
import { put, one, rows, nowIso } from '../b9/_b9.js';

export const LANGS = ['en', 'sw'];

/** Trims, removes control characters and enforces a length window. The message says which field was wrong. */
export function text(value, label, { min = 1, max = 2000, required = true } = {}) {
  const raw = value === undefined || value === null ? '' : String(value);
  // eslint-disable-next-line no-control-regex
  const clean = raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (!clean) {
    if (required) throw badRequest(`${label} is required`, { fields: [label] }, 'field_required');
    return '';
  }
  if (clean.length < min)
    throw badRequest(
      `${label} needs at least ${min} characters`,
      { fields: [label] },
      'field_too_short',
    );
  if (clean.length > max)
    throw badRequest(
      `${label} can be at most ${max} characters`,
      { fields: [label] },
      'field_too_long',
    );
  return clean;
}

export function oneOfList(value, list, label) {
  if (!list.includes(value))
    throw badRequest(
      `${label} must be one of: ${list.join(', ')}`,
      { fields: [label] },
      'field_invalid',
    );
  return value;
}

export const int = (value, label, { min = 0, max = 1e9 } = {}) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw badRequest(
      `${label} must be a whole number from ${min} to ${max}`,
      { fields: [label] },
      'field_invalid',
    );
  return n;
};

export const flag = (v) => (v ? 1 : 0);

/** Adds a notification for a candidate once per dedupe key. Returns true when a new one was written. */
export async function notify(ctx, studentRef, { kind, title, body, link = null, dedupe }) {
  if (!dedupe) throw new Error('notify needs a dedupe key');
  const exists = await one(
    ctx,
    'SELECT id FROM g2_notifications WHERE student_ref=$1 AND dedupe_key=$2',
    [studentRef, dedupe],
  );
  if (exists) return false;
  try {
    await put(ctx, 'g2_notifications', {
      student_ref: studentRef,
      kind,
      title,
      body,
      link,
      dedupe_key: dedupe,
      created_at: nowIso(ctx),
      read_at: null,
    });
    return true;
  } catch (e) {
    if (ctx.db.isUniqueViolation?.(e)) return false;
    throw e;
  }
}

/** The session row of a candidate's own session, refusing a finished one for write actions. */
export async function openSessionOf(ctx, p, sessionId, candSession, FINISHED) {
  const s = await candSession(ctx, p, sessionId);
  if (FINISHED.includes(s.state))
    throw conflict(`This is not available: your session is ${s.state}.`, 'session_finished');
  return s;
}

/** Student reference of a candidate principal. */
export const studentOf = (p) => p.studentRef || p.userRef;

/** Rolls a list of per-step flags into a percentage, ignoring steps that do not apply. */
export function percentDone(steps) {
  const applicable = steps.filter((s) => s.applies !== false);
  if (!applicable.length) return 100;
  return Math.round((100 * applicable.filter((s) => s.done).length) / applicable.length);
}

/** Everything a staff member may do on a candidate thread goes through here so the scope check is the same everywhere. */
export async function staffSession(ctx, p, sessionId, oneScoped) {
  return oneScoped(ctx, p, sessionId);
}

/** Inserts a row into a table whose key is not a generated id (preferences, flags, visits, contacts). */
export async function insert(ctx, table, row) {
  const cols = Object.keys(row);
  const vals = cols.map((c) =>
    row[c] !== null && typeof row[c] === 'object' ? JSON.stringify(row[c]) : row[c],
  );
  await ctx.db.query(
    `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`,
    vals,
  );
}

export { rows };
