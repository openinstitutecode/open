import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { currentRequest } from '../../kernel/reqctx.js';

const hex = (n) => crypto.randomBytes(n).toString('hex');
const nano = (ms) => String(BigInt(Math.round(ms * 1e6)));

export default defineService(
  { code: 'PRO-B7-OBS-003', key: 'b7Tracing', name: 'Distributed Tracing Span Exporter', status: 'blackbox', limitations: 'Span creation, parent/child linking, W3C trace-id reuse, the OTLP/HTTP JSON body and bounded batching are tested, and the export is tested against an injected fetch. NO real collector (OpenTelemetry Collector, Jaeger, Tempo) received a span, so acceptance of this body by a collector is untested.' },
  (ctx) => {
    const buf = (ctx.b7Spans ||= []); const MAX = 2000;
    return {
      /** Runs fn inside a span. The trace id is taken from the current request (W3C traceparent) when there is one; nested spans created through the returned child() link to this one. */
      async span(name, fn, attrs = {}, parent = null) {
        const r = currentRequest(); const traceId = parent?.traceId || (/^[0-9a-f]{32}$/.test(r?.traceId || '') ? r.traceId : hex(16)); const sp = { traceId, spanId: hex(8), parentSpanId: parent?.spanId || null, name: String(name).slice(0, 120), start: ctx.clock.now(), end: null, attrs: { ...attrs }, status: 'ok' };
        const child = (n, f, a) => this.span(n, f, a, sp);
        try { return await fn({ span: sp, child, setAttr: (k, v) => { sp.attrs[k] = v; } }); } catch (e) { sp.status = 'error'; sp.attrs['exception.message'] = String(e.message).slice(0, 200); throw e; } finally { sp.end = ctx.clock.now(); buf.push(sp); if (buf.length > MAX) buf.splice(0, buf.length - MAX); }
      },
      pending() { return buf.length; },
      /** OTLP/HTTP JSON (ExportTraceServiceRequest) for the buffered spans. */
      toOtlp(spans = buf) {
        const val = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? { intValue: String(v) } : { doubleValue: v }) : typeof v === 'boolean' ? { boolValue: v } : { stringValue: String(v).slice(0, 300) });
        return { resourceSpans: [{ resource: { attributes: [{ key: 'service.name', value: { stringValue: 'measur-proctoring' } }, { key: 'service.version', value: { stringValue: process.env.npm_package_version || '0.1.0' } }] }, scopeSpans: [{ scope: { name: 'proctor.b7' }, spans: spans.map((s) => ({ traceId: s.traceId, spanId: s.spanId, ...(s.parentSpanId ? { parentSpanId: s.parentSpanId } : {}), name: s.name, kind: 1, startTimeUnixNano: nano(s.start), endTimeUnixNano: nano(s.end ?? s.start), attributes: Object.entries(s.attrs).map(([key, v]) => ({ key, value: val(v) })), status: { code: s.status === 'error' ? 2 : 1 } })) }] }] };
      },
      /** Sends up to `batch` spans to PROCTOR_OTLP_URL. Spans stay buffered when the collector is unreachable (bounded), and leave only after a 2xx answer. */
      async flush({ batch = 200, fetchImpl = ctx.fetchImpl || globalThis.fetch, url = process.env.PROCTOR_OTLP_URL } = {}) {
        if (!url) return { exported: 0, reason: 'PROCTOR_OTLP_URL not set', pending: buf.length }; if (!buf.length) return { exported: 0, pending: 0 }; const part = buf.slice(0, batch);
        try { const res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(this.toOtlp(part)), signal: AbortSignal.timeout(5000) }); if (!res.ok) return { exported: 0, error: `collector HTTP ${res.status}`, pending: buf.length }; buf.splice(0, part.length); return { exported: part.length, pending: buf.length }; } catch (e) { return { exported: 0, error: String(e.message).slice(0, 120), pending: buf.length }; }
      },
    };
  },
);
