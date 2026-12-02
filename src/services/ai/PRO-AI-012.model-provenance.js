import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-AI-012', key: 'modelProvenance', name: 'Model Version Tracking', status: 'built' },
  () => ({
    /**
     * Any AI-category event must say which model/rule produced it, with version and the threshold used. Events without
     * provenance are rejected at ingestion (nothing anonymous can influence review priority).
     */
    validate(modelRef) {
      if (!modelRef || typeof modelRef !== 'object') throw badRequest('AI-generated events must carry modelRef {name, version, threshold?}', null, 'model_provenance_required');
      if (typeof modelRef.name !== 'string' || !modelRef.name || typeof modelRef.version !== 'string' || !modelRef.version) throw badRequest('modelRef.name and modelRef.version are required', null, 'model_provenance_required');
      return { name: modelRef.name.slice(0, 80), version: modelRef.version.slice(0, 40), threshold: typeof modelRef.threshold === 'number' ? modelRef.threshold : null, ...(typeof modelRef.artifactSha256 === 'string' && /^[0-9a-f]{64}$/i.test(modelRef.artifactSha256) ? { artifactSha256: modelRef.artifactSha256.toLowerCase() } : {}) };
    },
    /** Applies the policy's minimum confidence: below it, an indicator is stored but never raises review priority. */
    meetsThreshold(session, confidence) {
      const min = pj(session.policy_snapshot).ai.minConfidence;
      return typeof confidence === 'number' && confidence >= min;
    },
  }),
);
