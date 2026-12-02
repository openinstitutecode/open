// Shared helpers for Batch G3 desk services: everything the Batch G2 helpers offer, plus the few things the desk services all need.
export * from '../g2/_g2.js';
import { badRequest, conflict, notFound, forbidden } from '../g2/_g2.js';
import {
  rows,
  one,
  put,
  nowIso,
  need,
  can,
  scopedSessions,
  oneScoped,
  ms,
  marks,
} from '../g2/_g2.js';

export const MINUTE = 60000;
export const LIVE = ['waiting', 'admitted', 'active', 'paused', 'locked', 'disconnected'];
export const BANDS = ['critical', 'attention', 'normal'];
export const BAND_RANK = { critical: 0, attention: 1, normal: 2 };
export const SEVERITIES = ['info', 'low', 'medium', 'high', 'critical'];

/** Who is acting. Preferences, saved views and bookmarks belong to the person, never to the role. */
export const ownerOf = (p) => p.userRef;

/** Whole minutes, never negative. */
export const minutesOf = (millis) => Math.max(0, Math.round(Number(millis || 0) / MINUTE));

/** The exam row, refused when it belongs to another institution. */
export async function loadExam(ctx, p, examId) {
  const exam = await one(ctx, 'SELECT * FROM portal_exams WHERE exam_id=$1 AND institution_id=$2', [
    examId,
    p.inst,
  ]);
  if (!exam) throw notFound('No such exam');
  return exam;
}

/** Supervisors (oversight.view) see every session of an exam; invigilators see only those they are assigned to. */
export async function examSessions(ctx, p, examId, states = null) {
  await loadExam(ctx, p, examId);
  return scopedSessions(ctx, p, { examId, states });
}

/** The institution-wide exam list for a supervisor-level page. */
export async function examsInScope(ctx, p, { openOnly = false } = {}) {
  const list = await rows(
    ctx,
    'SELECT exam_id, title, opens_at, closes_at, duration_minutes, status FROM portal_exams WHERE institution_id=$1 ORDER BY opens_at DESC',
    [p.inst],
  );
  return openOnly ? list.filter((e) => ['open', 'scheduled'].includes(e.status)) : list;
}

/** The flat list of board tiles, already scoped to this person. */
export async function boardTiles(ctx, p, examId = null) {
  const board = await ctx.svc.b8InvBoard.board(p, examId);
  const groups = (board.data || board).groups || {};
  return BANDS.flatMap((b) => groups[b] || []);
}

/** Everyone who has acted as staff on this system. Used to check an @mention or a re-assignment target is a real person. */
export async function knownStaff(ctx) {
  const sets = await Promise.all([
    rows(ctx, 'SELECT DISTINCT invigilator AS u FROM invigilator_assignments'),
    rows(ctx, 'SELECT DISTINCT author AS u FROM invigilator_notes'),
    rows(ctx, 'SELECT DISTINCT actor AS u FROM proctoring_audit_logs'),
    rows(ctx, 'SELECT DISTINCT owner AS u FROM g3_desk_prefs'),
  ]);
  return new Set(
    sets
      .flat()
      .map((r) => r.u)
      .filter(Boolean),
  );
}

/** A short, plain description of what an event type means to a person at a desk. Falls back to the type with spaces. */
const EVENT_WORDS = {
  focus_lost: 'The exam window lost focus',
  focus_regained: 'The exam window regained focus',
  visibility_hidden: 'The exam tab was hidden',
  visibility_visible: 'The exam tab came back into view',
  fullscreen_exit: 'The candidate left full screen',
  fullscreen_enter: 'The candidate went back to full screen',
  heartbeat_lost: 'The connection went quiet',
  heartbeat_recovered: 'The connection came back',
  stream_lost: 'A camera or microphone feed stopped',
  stream_recovered: 'A camera or microphone feed came back',
  stream_quality_poor: 'A feed became poor quality',
  clipboard_attempt: 'Something was copied or pasted',
  indicator_face_absent: 'No face was seen for a short while',
  face_absence_prolonged: 'No face was seen for a long while',
  indicator_multiple_faces: 'More than one face was seen briefly',
  multiple_faces_sustained: 'More than one face was seen for a while',
  multiple_speakers_sustained: 'More than one voice was heard for a while',
  face_presence_changed: 'A face appeared or disappeared',
  virtual_camera_suspected: 'The camera may be a virtual camera',
  screen_surface_not_approved: 'The shared screen was not the one that was asked for',
  session_created: 'The candidate entered the waiting room',
  session_started: 'The exam started',
  session_submitted: 'The candidate submitted',
  session_terminated: 'The attempt was ended',
  session_paused: 'The exam was paused',
  session_resumed: 'The exam was resumed',
  break_requested: 'The candidate asked for a break',
  break_decided: 'A break request was answered',
  break_started: 'A break began',
  break_returned: 'The candidate came back from a break',
  candidate_question_asked: 'The candidate asked a question',
  candidate_emergency_declared: 'The candidate declared an emergency',
};
export const eventWords = (type) =>
  EVENT_WORDS[type] ||
  String(type || 'event')
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());

/** Case-insensitive check that text does not accuse or prejudge. Used for anything a candidate will read. */
export const ACCUSING =
  /\b(cheat|cheating|cheater|liar|lying|fraud|guilty|caught|disqualif|fail you|expel)\w*/i;
export function assertCalm(value, label = 'The wording') {
  if (ACCUSING.test(String(value || '')))
    throw badRequest(
      `${label} must not accuse or prejudge. Describe what happened, not what it means.`,
      { fields: [label] },
      'accusatory_wording',
    );
  return value;
}

/** Groups a list into buckets by a function and returns them as an object. */
export function bucket(list, keyFn) {
  const out = {};
  for (const item of list) (out[keyFn(item)] ||= []).push(item);
  return out;
}

/** Writes one audit entry for a desk action. */
export const record = (ctx, p, action, type, id, details = {}) =>
  ctx.svc.auditLog.record({
    actor: p.userRef,
    role: p.roles[0],
    action,
    targetType: type,
    targetId: String(id),
    details,
  });

/** Returns a copy of a row list as plain objects keyed in camelCase for the ones the pages read most. */
export const camel = (row) =>
  Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]),
  );

/** Inserts a row exactly as given, with no generated id, for the tables whose key is one of their own columns. */
export async function insert(ctx, table, row) {
  const cols = Object.keys(row);
  await ctx.db.query(
    `INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')})`,
    cols.map((c) =>
      row[c] !== null && typeof row[c] === 'object' ? JSON.stringify(row[c]) : row[c],
    ),
  );
}

/** Parses JSON that a database may hand back as text or as an object. */
export const asJson = (v, fallback = null) => {
  if (v === null || v === undefined) return fallback;
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return fallback;
  }
};

export {
  rows,
  one,
  put,
  nowIso,
  need,
  can,
  scopedSessions,
  oneScoped,
  ms,
  marks,
  badRequest,
  conflict,
  notFound,
  forbidden,
};

export const PREF_DEFAULTS = {
  density: 'comfortable',
  sound: 0,
  flash: 1,
  sort_key: 'priority',
  sort_dir: 'asc',
  default_view: null,
  wall_quality: {},
};

/** The preference row for a person; the defaults when they have never saved one. */
export async function prefsRow(ctx, owner) {
  const r = await one(ctx, 'SELECT * FROM g3_desk_prefs WHERE owner=$1', [owner]);
  if (!r) return { owner, ...PREF_DEFAULTS, updated_at: null };
  return { ...r, wall_quality: asJson(r.wall_quality, {}) };
}

/** Creates or updates the preference row with exactly the columns given. */
export async function savePrefs(ctx, owner, patch) {
  const cur = await prefsRow(ctx, owner);
  const next = { ...cur, ...patch, owner, updated_at: nowIso(ctx) };
  const wall = JSON.stringify(next.wall_quality || {});
  const exists = await one(ctx, 'SELECT owner FROM g3_desk_prefs WHERE owner=$1', [owner]);
  if (exists) {
    await ctx.db.query(
      'UPDATE g3_desk_prefs SET density=$1, sound=$2, flash=$3, sort_key=$4, sort_dir=$5, default_view=$6, wall_quality=$7, updated_at=$8 WHERE owner=$9',
      [
        next.density,
        next.sound,
        next.flash,
        next.sort_key,
        next.sort_dir,
        next.default_view,
        wall,
        next.updated_at,
        owner,
      ],
    );
  } else {
    await ctx.db.query(
      'INSERT INTO g3_desk_prefs (owner, density, sound, flash, sort_key, sort_dir, default_view, wall_quality, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [
        owner,
        next.density,
        next.sound,
        next.flash,
        next.sort_key,
        next.sort_dir,
        next.default_view,
        wall,
        next.updated_at,
      ],
    );
  }
  return next;
}
