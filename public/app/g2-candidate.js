// MEASUR Proctoring frontend, Batch G2: candidate exam-time depth and self-service.
// G1 is loaded first so that anything G2 replaces (routes marked { replaces: true }) is really replaced, never duplicated.
import './g1-candidate.js';
import './g2-prepare-a.js';
import './g2-prepare-b.js';
import './g2-prepare-c.js';
import './g2-exam.js';
import './g2-finish.js';
import './g2-concern.js';
import './g2-home.js';
import './g2-guides.js';
import { bus } from './g1-core.js';
import { loadCandidatePrefs, applyReading } from './g2-kit.js';

// Reading comfort (large print, language) applies to every candidate page, not only the ones that show the controls.
applyReading();
loadCandidatePrefs().catch(() => {
  /* the mirror kept on this device is used until the server answers */
});
bus.on?.('g2-prefs', applyReading);
