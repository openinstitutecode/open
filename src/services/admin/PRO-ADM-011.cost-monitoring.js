import { defineService } from '../../kernel/define.js';
import { examFilter, requireReport } from './_report.js';

export default defineService(
  { code: 'PRO-ADM-011', key: 'costMonitoring', name: 'Service Cost Monitoring', status: 'built', },
  (ctx) => ({
    async report(principal, { examId = null, pricePerGbMonth = 0, pricePerGbIngress = 0, pricePerThousandInferences = 0, externalMediaGbByExam = {}, pricePerGbExternalMedia = 0 } = {}) {
      requireReport(ctx, principal);
      const f = examFilter(examId);
      const stored = (await ctx.db.query(`SELECT s.exam_id, COALESCE(SUM(e.size_bytes),0) AS b, COUNT(DISTINCT s.id) AS sessions FROM proctoring_evidence e JOIN proctoring_sessions s ON s.id=e.session_id WHERE e.state='sealed' AND s.institution_id=$1${f.sql} GROUP BY s.exam_id`, [principal.inst, ...f.params])).rows;
      const streamed = (await ctx.db.query(`SELECT s.exam_id, COALESCE(SUM(st.bytes_total),0) AS b FROM proctoring_streams st JOIN proctoring_sessions s ON s.id=st.session_id WHERE s.institution_id=$1${f.sql} GROUP BY s.exam_id`, [principal.inst, ...f.params])).rows;
      const infer = (await ctx.db.query('SELECT s.exam_id, COUNT(*) AS n FROM ai_samples a JOIN proctoring_sessions s ON s.id=a.session_id WHERE s.institution_id=$1 GROUP BY s.exam_id', [principal.inst])).rows;
      const GB = 1024 ** 3;
      return stored.map((r) => {
        const ing = Number(streamed.find((x) => x.exam_id === r.exam_id)?.b || 0);
        const sGb = Number(r.b) / GB, iGb = ing / GB; const nInf = Number(infer.find((x) => x.exam_id === r.exam_id)?.n || 0); const extGb = Number(externalMediaGbByExam[r.exam_id] || 0);
        return { examId: r.exam_id, sessions: Number(r.sessions), storedBytes: Number(r.b), streamedBytes: ing, estimatedMonthlyStorageCost: Math.round(sGb * pricePerGbMonth * 100) / 100, estimatedIngressCost: Math.round(iGb * pricePerGbIngress * 100) / 100, inferenceSamples: nInf, estimatedInferenceCost: Math.round((nInf / 1000) * pricePerThousandInferences * 100) / 100, externalMediaGb: extGb, estimatedExternalMediaCost: Math.round(extGb * pricePerGbExternalMedia * 100) / 100,
          costPerSession: Number(r.sessions) ? Math.round(((sGb * pricePerGbMonth + iGb * pricePerGbIngress + (nInf / 1000) * pricePerThousandInferences + extGb * pricePerGbExternalMedia) / Number(r.sessions)) * 10000) / 10000 : null };
      });
    },
  }),
);
