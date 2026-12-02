import assert from 'node:assert/strict';
import crypto from 'node:crypto';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
/** Uploads evidence through the candidate API; partial leaves it unfinished (half the bytes, not sealed). */
export async function upload(c, data, { seal = true, partial = false } = {}) { let r = await c.live('POST', '/v1/live/evidence', { kind: 'log_export', mime: 'application/json', expectedBytes: data.length, declaredSha256: sha(data) }); assert.equal(r.status, 200, JSON.stringify(r.body)); const id = r.body.id; r = await c.live('PUT', `/v1/live/evidence/${id}?offset=0`, null, { rawBody: partial ? data.subarray(0, Math.floor(data.length / 2)) : data }); assert.equal(r.status, 200, JSON.stringify(r.body)); if (seal) { r = await c.live('POST', `/v1/live/evidence/${id}/seal`, {}); assert.equal(r.status, 200, JSON.stringify(r.body)); } return id; }
