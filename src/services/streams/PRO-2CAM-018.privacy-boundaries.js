import { defineService } from '../../kernel/define.js';
import { getPath } from '../../kernel/util.js';

// areas that a second camera must never be pointed at
const FORBIDDEN = /\b(bed|bedroom|bath|toilet|shower|changing|family|children|child|neighbo|window onto|street)\b/i;

export default defineService(
  { code: 'PRO-2CAM-018', key: 'privacyBoundaries', name: 'Secondary-Camera Privacy Boundaries', status: 'built',
    limitations: 'The approved area and boundary text are enforced and shown; what the camera actually sees depends on how the person places it, which software cannot control.', },
  () => ({
    check(settings) {
      const out = [];
      const v = (p) => getPath(settings, p);
      if (v('secondaryCamera.mode') === 'off') return out;
      const area = v('secondaryCamera.approvedArea');
      if (typeof area !== 'string' || area.trim().length < 15) {
        out.push({ severity: 'error', path: 'secondaryCamera.approvedArea', message: 'A secondary camera needs a written description (≥15 chars) of the approved assessment area, e.g. "desk surface and hands, no view of the rest of the room"' });
      } else if (FORBIDDEN.test(area)) {
        out.push({ severity: 'error', path: 'secondaryCamera.approvedArea', message: 'The approved area names a private or third-party area; limit capture to the assessment workspace' });
      }
      if (v('secondaryCamera.recording') === true && v('privacy.justifications.secondaryCamera') === undefined) {
        out.push({ severity: 'error', path: 'secondaryCamera.recording', message: 'Recording the secondary camera needs its own justification' });
      }
      return out;
    },
    /** Text shown to the candidate (placement guide + boundary), taken from the frozen policy. */
    notice(settings) {
      const a = settings.secondaryCamera;
      return a.mode === 'off' ? null : { approvedArea: a.approvedArea, guide: a.placementGuide || 'Place the second camera so that only your desk surface and hands are visible. Do not point it at other people or private areas.' };
    },
  }),
);
